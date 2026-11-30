// v4.6.2 重构·渲染层抽出：商店单卡 HTML 片段。
//
// 为什么拆：shop.js 之前把「class/文案/结构」全写在业务分支里，突出部（?/满级/可购）
//   各自复制一份 innerHTML，改一处样式要动三个地方，也没法在不建 DOM 的情况下断言文案。
//   这里只做「数据 → HTML 字符串」，不读 S、不建元素；DOM 动作与事件仍留在 shop.js。
//   结构类名（item / locked / owned-item / name / count / desc / cost）与旧实现逐字一致。

const esc = s => String(s == null ? '' : s);

/** 等级计数文案：满级项 Lv.n/max，其余 ×n。 */
export function levelCountText(owned, maxLevel) {
  return maxLevel ? `Lv.${owned}/${maxLevel}` : `×${owned}`;
}

/** 未解锁卡：不泄露名字/成本/效果。 */
export function lockedItemHtml(hint) {
  return `<div class="name"><span>???</span></div><div class="desc">${esc(hint)}</div><div class="cost">—</div>`;
}

/** 可购卡。 */
export function itemHtml({ name, level, desc, cost, unit = '' }) {
  return `<div class="name"><span>${esc(name)}</span><span class="count mono">${esc(level)}</span></div>
    <div class="desc">${esc(desc)}</div>
    <div class="cost mono">${esc(cost)}${unit}</div>`;
}

/** 满级卡（购买入口已移除）。 */
export function maxedItemHtml({ name, lv, maxLevel, desc }) {
  return `<div class="name"><span>${esc(name)}</span><span class="count mono">Lv.${Math.min(lv, maxLevel)}/${maxLevel} 满</span></div>
      <div class="desc">${esc(desc)}</div>
      <div class="cost mono">已满级</div>`;
}
