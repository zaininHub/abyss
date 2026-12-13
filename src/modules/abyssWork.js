// v5.2.2：深渊长线升级的游戏天工期运行时（裂隙强化 / 遗物共用）。
//
// 结算挂 FRAME 帧系统，只看 timedDone（gameNow 游戏时钟），与 dt 大小无关；
// 暂停/离线随 S.gameMs 自然冻结，计时字段绝不进 ABSOLUTE_CLOCK_PATHS。
// 依赖方向单向：本模块 → rift/relics/data；rift/relics 只消费 data/abyssTracks，不反向 import 本模块。
import { S, save } from '../state.js';
import { timedDone, fmtRemainDays } from '../core/timed.js';
import { dirty } from '../core/runtime.js';
import { ABYSS_TRACKS, ensureWork, workState } from '../data/abyssTracks.js';
import { applyRiftUpgrade } from './rift.js';
import { applyRelicLevel } from './relics.js';

/** 到点结算：升级 +1 并清工期；类别揭示由 abyssTracks.visibleGroup 按已购等级自动推进。 */
export function stepAbyssWork(_dt, st = S) {
  const w = ensureWork(st);
  let changed = false;
  for (const track of Object.keys(ABYSS_TRACKS)) {
    for (const [id, rec] of Object.entries(w[track])) {
      if (!timedDone(rec, st)) continue;
      delete w[track][id];
      if (track === 'rift') applyRiftUpgrade(id, st);
      else applyRelicLevel(id, st);
      changed = true;
    }
  }
  if (changed) {
    save(st);
    dirty.riftTab = true;
    dirty.relics = true;
  }
  return { changed };
}

/** 300ms 原地刷新进度条（纯 width/textContent，不动 DOM 结构，不吞点击）。
 *  v5.2.5：剩余天数按星际探索范本挂在按钮上（data-abyss-eta），条内不再重复写字。 */
export function refreshAbyssWorkBars(st = S) {
  if (typeof document === 'undefined') return;
  for (const el of document.querySelectorAll('[data-abyss-bar]')) {
    const [track, id] = String(el.dataset.abyssBar || '').split(':');
    if (!ABYSS_TRACKS[track]) continue;
    const s = workState(track, id, st);
    const bar = el.querySelector('i');
    if (bar) bar.style.width = `${s.pct.toFixed(1)}%`;
    el.setAttribute('aria-valuenow', s.pct.toFixed(1));
    const eta = document.querySelector(`[data-abyss-eta="${track}:${id}"]`);
    if (eta) eta.textContent = s.active ? `剩余 ${fmtRemainDays(s.remain)}` : '即将完成';
  }
}
