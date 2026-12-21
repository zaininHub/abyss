// v5.x 异形：组织异形模块（运行层：口粮维持 tick / 异兽 tab 内分区渲染）。
// 归属：挂在 religions.tickReligion 的编年史节拍之后（在线时间口径，与在线节拍一致）。
// 渲染：挂在 frameSystems 的 1s 快刷（与 renderPetGrid 同点），容器 #shape-grid（tab-pets 内）。
// 新规格（用户拍板）：随组织解锁显形，不再购买/精进/消耗 FP；固定加成；
//   口粮与异兽共享 S.petFood，按异兽果腹逻辑进食/消耗，断粮归零休眠但绝不死亡。
import { S } from '../state.js';
import { dirty, log } from '../core/runtime.js';
import { FAITH_ORGS } from '../data/faithCampaigns.js';
import {
  HUNGER_MAX, HUNGER_EAT_RATE, HUNGER_DECAY_RATE, HUNGER_SLOW_BELOW,
} from '../data/pets.js';
import {
  SHAPES, shapeGateOpen, shapesUnlocked, shapeBonusPct,
} from '../data/shapes.js';

export { shapesUnlocked }; // 供 main.js（tab 门控）与测试复用

export function ensureShapes(st = S) {
  if (!st.religion || typeof st.religion !== 'object') st.religion = {};
  if (!st.religion.shapes || typeof st.religion.shapes !== 'object') st.religion.shapes = {};
  return st.religion.shapes;
}

// 口粮维持：与异兽同一套「饿了才吃 / 一口吃饱」逻辑；果腹归零 → 休眠（效果暂停，不死亡）。
// 只有已满足自动显形条件（组织发源地建成 + 派驻线程）的异形才进食与生效。
export function tickShapes(dt, st = S) {
  if (!(dt > 0)) return;
  const recs = ensureShapes(st);
  const hasFood = (st.petFood || 0) > 0;
  for (const def of SHAPES) {
    if (!shapeGateOpen(st, def)) continue;
    let rec = recs[def.org];
    if (!rec) {
      rec = recs[def.org] = { hunger: HUNGER_MAX, dormant: false };
      log(`${def.icon} 异形【${def.name}】随组织解锁显形（口粮与异兽共享）`, 'good');
      dirty.religion = true;
      dirty.top = true;
    } else if (rec.hunger == null) {
      rec.hunger = HUNGER_MAX;
    }
    const h0 = rec.hunger;
    if (hasFood && h0 < HUNGER_SLOW_BELOW) {
      const need = (HUNGER_MAX - h0) / HUNGER_EAT_RATE;
      const take = Math.min(need, st.petFood || 0);
      st.petFood = (st.petFood || 0) - take;
      rec.hunger = Math.min(HUNGER_MAX, h0 + take * HUNGER_EAT_RATE);
    } else {
      rec.hunger = Math.max(0, h0 - HUNGER_DECAY_RATE * dt);
    }
    const dormant = rec.hunger <= 0;
    if (dormant !== !!rec.dormant) {
      rec.dormant = dormant;
      log(dormant
        ? `${def.icon} 异形【${def.name}】因口粮耗尽休眠（效果暂停，补充口粮后自动恢复）`
        : `${def.icon} 异形【${def.name}】恢复了显形`, dormant ? 'bad' : 'good');
      dirty.religion = true;
      dirty.top = true;
    }
    if (rec.hunger !== h0) dirty.top = true;
  }
}

// ===== 渲染（已显形异形并入 #pet-grid；未显形类目置于底部 #shape-grid）=====
let _shapeSig = '';

export function ownedShapeDefs(st = S) {
  if (!shapesUnlocked(st)) return [];
  return SHAPES.filter(def => shapeGateOpen(st, def));
}

function lockedShapeDefs(st = S) {
  if (!shapesUnlocked(st)) return [];
  const chronLines = st && st.religion && st.religion.chron && st.religion.chron.lines;
  return SHAPES.filter(def => {
    if (shapeGateOpen(st, def)) return false;
    const line = chronLines && chronLines[def.line];
    if (line && line.splitOrg && line.splitOrg !== def.org) return false;
    return true;
  });
}

export function shapeCardHtml(def, rec) {
  const org = FAITH_ORGS[def.org];
  const orgTag = org ? `${org.icon} ${org.name}` : def.org;
  const dormant = !!(rec && rec.dormant);
  const hunger = rec && rec.hunger != null ? rec.hunger : HUNGER_MAX;
  const hgPct = Math.min(100, Math.floor(hunger / HUNGER_MAX * 100));
  const hgCls = hgPct >= Math.floor(HUNGER_SLOW_BELOW / HUNGER_MAX * 100) ? 'food' : 'food low';
  const pct = shapeBonusPct(def);
  const pctText = pct >= 10 ? pct.toFixed(0) : pct.toFixed(1).replace(/\.0$/, '');
  return `<div class="pet-card${dormant ? ' cant' : ''}" data-shape-owned="${def.org}">
    <div class="icon">${def.icon}</div><div class="n">${def.name}</div>
    <div class="lv" style="color:var(--text-3)">${orgTag}</div>
    <div class="pet-fx" title="当前加成">${def.bonus.label} +${pctText}%</div>
    <div class="pet-bar ${hgCls}" data-shape-hunger="${def.org}" title="果腹度 ${Math.floor(hunger)}/${HUNGER_MAX}（${hgPct}%）——与全部异兽共享口粮"><div style="width:${hgPct}%"></div><span>果腹 ${hgPct}%</span></div>
    ${dormant ? '<div style="grid-column:1/-1;font-size:10px;color:var(--warn,#e0a84e);line-height:1.2">💤 休战中</div>' : ''}
  </div>`;
}

export function renderShapeGrid(container, st = S) {
  if (!container) return;
  if (!shapesUnlocked(st)) {
    if (container.childElementCount > 0 || container.innerHTML) { container.innerHTML = ''; _shapeSig = ''; }
    return;
  }
  const defs = lockedShapeDefs(st);
  if (defs.length === 0) {
    if (container.childElementCount > 0 || container.innerHTML) { container.innerHTML = ''; _shapeSig = ''; }
    return;
  }
  const sig = defs.map(def => def.org).join('|');
  if (sig !== _shapeSig || container.childElementCount === 0) {
    _shapeSig = sig;
    let html = `<div style="grid-column:1/-1;font-size:12px;font-weight:700;color:var(--purple,#b18cff);letter-spacing:1px;margin:10px 0 4px;border-top:1px solid var(--border);padding-top:8px">异形</div>`;
    html += defs.map(def => {
      const org = FAITH_ORGS[def.org];
      const orgTag = org ? `${org.icon} ${org.name}` : def.org;
      return `<div class="pet-card cant" data-shape-locked="${def.org}">
        <div class="icon">${def.icon}</div><div class="n">${def.name}</div>
        <div class="lv" style="color:var(--text-3)">未解锁</div>
        <div class="pet-fx">${orgTag} · 组织显形后加入</div></div>`;
    }).join('');
    container.innerHTML = html;
  }
}

// 保留入口：新规下异形卡不再有购买/精进按钮，绑定为无操作占位以兼容 main.js 启动链。
export function bindShapeGrid(container) {
  if (!container || container.dataset.shapeBound) return;
  container.dataset.shapeBound = '1';
}
