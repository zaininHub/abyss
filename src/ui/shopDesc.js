// v4.6.2 重构·渲染层（第二段）：商店卡面「效果描述」。
//
// 为什么拆：vaultDesc / storageDesc / threadEffectDesc 是「临时 +1 级 → 重算 → 还原」的读侧文案，
//   却写死在 shop.js 里并直接调容量/薪资函数，既不能单测（要造全套状态），也无法复用。
//   这里改成工厂：依赖（容量函数、薪资函数、fmt、withTempLv）全部由调用方注入；
//   同时保留一个 deps 值对象，测试可用假函数驱动文案分支。
//
// 文案口径与旧实现逐字一致（「+变化量」而不是「购买后总量」）。
// v5.1.0-alpha 反馈②：「本级无提升 / 本级已达上限」这类否定式文案全部下线——
//   增量为 0（被上限公式钳住）时中性展示「当前上限」，不再给玩家制造「买了没用」的困惑。
//   仅改卡面文案，容量公式与购买逻辑零改动。

const EP_STORAGE_IDS = ['storage', 'reserve_bin', 'deep_bin', 'cache'];

export function deltaStr(diff, unit, fmt) {
  const abs = Math.abs(diff);
  if (!(abs > 1e-9)) return null;
  return `${diff > 0 ? '+' : '-'}${fmt(abs)}${unit}`;
}

export function stripPct(desc) {
  return (desc || '').replace(/\s*[+×-][\d.]+(%|\/级|\/s)?.*$/, '').trim();
}

/**
 * @param {object} deps
 * @param {(v:number)=>string} deps.fmt
 * @param {(id:string, kind?:string)=>number} deps.epCapAfterBuy
 * @param {()=>number} deps.epStorageCap
 * @param {()=>number} deps.staffSalaryPerSec
 * @param {()=>number} deps.staffOutputPerSec
 * @param {(bucket:string, id:string, fn:()=>number)=>number} deps.withTempLv
 * @param {Record<string, ()=>number>} deps.vaultCaps      rp_vault/dm_vault/pt_vault/faith_vault → 当前上限
 * @param {Record<string, ()=>{floor:number, ratio:number}>} deps.vaultParts  产出基座明细（可选）
 */
export function createShopDesc(deps) {
  const vaultRes = [
    ['rp_vault', 'RP', 'rp_vault'],
    ['dm_vault', 'DM', 'dm_vault'],
    ['pt_vault', 'PT', 'pt_vault'],
    ['faith_vault', 'FP', 'faith_vault'],
  ];

  function vaultDesc(u) {
    const row = vaultRes.find(([id]) => id === u.id);
    if (!row) return null;
    const [, label, capKey] = row;
    const capFn = deps.vaultCaps[capKey];
    if (!capFn) return null;
    const before = capFn();
    const after = deps.withTempLv('upgrades', u.id, capFn);
    if (after <= before) return `${label} 上限 ${deps.fmt(before)}`;
    let s = `${label} 上限 +${deps.fmt(after - before)}`;
    const partsFn = deps.vaultParts && deps.vaultParts[u.id];
    if (partsFn) {
      const p = partsFn();
      if (p && p.floor > 0) s += ` · 产出基座 ${deps.fmt(p.floor)}（EP 上限 +${Math.round(p.ratio * 100)}%）`;
    }
    return s;
  }

  function threadEffectDesc(u) {
    const isOut = u.id === 'cpu' || u.id === 'gpu';
    const isCost = ['subsist1', 'subsist2', 'subsist3', 'mem'].includes(u.id);
    if (!isOut && !isCost && u.id !== 'cache') return null;
    const label = stripPct(u.desc) || (isOut ? '线程产出' : '线程消耗');
    if (u.id === 'cache') {
      const capBefore = deps.epStorageCap();
      const capAfter = deps.epCapAfterBuy(u.id);
      const capDelta = capAfter - capBefore;
      const s = deltaStr(deps.withTempLv('upgrades', u.id, deps.staffSalaryPerSec) - deps.staffSalaryPerSec(), ' EP/s', deps.fmt);
      const capStr = capDelta > 0 ? `EP 存储上限 +${deps.fmt(capDelta)}` : `EP 存储上限 ${deps.fmt(capBefore)}`;
      return `${capStr}${s ? '，线程消耗 ' + s : ''}`;
    }
    const metric = isOut ? deps.staffOutputPerSec : deps.staffSalaryPerSec;
    const d = deltaStr(deps.withTempLv('upgrades', u.id, metric) - metric(), ' EP/s', deps.fmt);
    return d ? `${label} ${d}` : null;
  }

  function storageDesc(u) {
    const vd = vaultDesc(u);
    if (vd) return vd;
    const th = threadEffectDesc(u);
    if (th) return th;
    if (!EP_STORAGE_IDS.includes(u.id)) return u.desc || '';
    try {
      const before = deps.epStorageCap();
      const after = deps.epCapAfterBuy(u.id);
      const delta = after - before;
      // v4.8.7：只显示升级后的上限增量（不再显示总容量）
      return delta > 0 ? `EP上限 +${deps.fmt(delta)}` : `EP上限 ${deps.fmt(before)}`;
    } catch { return u.desc || ''; }
  }

  return { vaultDesc, threadEffectDesc, storageDesc, deltaStr: (d, u) => deltaStr(d, u, deps.fmt), stripPct };
}
