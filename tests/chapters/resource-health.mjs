// v5.2.2：CH 章节推演的判定真源——「主子资源不溢出 / 不不足，产出的子资源至少能推动本章子玩法」。
//
// 用户口径：CH 是尽量模拟真实玩家操作的游戏测试，不是「多少天推进到下一章」的竞速；
//   游戏规定了 EP 直接转化的子资源（RP / PT / DM / FP 有上限），所以 CH 要保证：
//     ① 不溢出：贴顶期间仍在进账 = 产出被上限截断白白丢掉（EP 扑出来）；
//     ② 不不足：已点亮且本章在产出的资源，不能整章零余额又零消耗（断供）；
//     ③ 能推动：本章要有真实购买或子玩法计数增长，产出的子资源不能被上限截断浪费。
//   「usable」（有消耗，或攒出了 cap 2% 以上的可用余额）是逐资源观测项，不单独判 FAIL：
//   渐进披露下某章刚解锁 DM/PT 但还没到对应子玩法，攒着不花是正常的，不该判死整章。
//
// 两个刻意排除的假阳性（首轮 60 天采样实测）：
//   - FP 唤醒时由 religions.js 直接灌满 faithCap()，且 economy.js 明确「信仰满仓：不产出不消耗」，
//     是为赞颂准备的设计态；贴顶但无进账不算溢出。
//   - PT 的 resDiscovered 锚点由玩法解锁点亮，不等于本章该子玩法已经启动；
//     没有产出记录就不纳入「不足 / 推动」判定（渐进披露下这是正常的）。
const LABEL = { ep: 'EP', rp: 'RP', pt: 'PT', dm: 'DM', faith: 'FP' };
/** 累计统计键与余额键不同名（FP 的统计口径是 'fp'）。 */
const STAT_KEY = { ep: 'ep', rp: 'rp', pt: 'pt', dm: 'dm', faith: 'fp' };
export const MAIN_RESOURCES = Object.freeze(['ep', 'rp', 'pt', 'dm', 'faith']);

/** 贴顶且仍有进账的天数达到该值，认定为溢出（60 天窗口里约占 1/6）。 */
export const OVERFLOW_WASTE_DAYS = 10;
const r2 = n => Math.round((Number(n) || 0) * 100) / 100;

/** 累计统计的本章增量：晋升会清零，只累加正向差分。 */
function cumulativeDelta(daily, field, key) {
  let sum = 0;
  for (let i = 1; i < daily.length; i++) {
    const prev = Number((daily[i - 1][field] || {})[key]) || 0;
    const cur = Number((daily[i][field] || {})[key]) || 0;
    if (cur > prev) sum += cur - prev;
  }
  return sum;
}

/**
 * @param {{daily:Array, stats?:object, pageErrors?:number}} input 逐日采样（run-range.daily）
 */
export function evaluateResourceHealth({ daily = [], stats = {}, pageErrors = 0 } = {}) {
  const days = daily.length;
  const issues = [];
  const resources = {};
  if (days < 7) return { ok: false, issues: [`采样天数不足（${days} 天）`], days, resources, subPlayDelta: {}, buyDelta: 0 };

  for (const key of MAIN_RESOURCES) {
    const statKey = STAT_KEY[key];
    const series = daily
      .map(d => ({
        cur: Number(d.res && d.res[key]) || 0,
        cap: Number(d.resCap && d.resCap[key]) || 0,
        gain: Number((d.gain || {})[statKey]) || 0,
        spent: Number((d.spent || {})[statKey]) || 0,
      }))
      .filter(x => x.cap > 0);
    if (!series.length) continue; // 该资源没有上限口径（不该发生），跳过而不是静默兜底
    const cap = series[series.length - 1].cap;
    const peak = Math.max(...series.map(x => x.cur));
    const producedDays = series.filter(x => x.cur > 0).length;
    const stallDays = series.filter(x => x.cur / x.cap >= 0.98).length;
    // 先扣掉正常补仓与当天消耗。晋升清零不跨局差分，浮点尾差不算溢出。
    const wasteDays = series.filter((x, i) => {
      const prev = series[i - 1];
      if (!prev || x.cur / x.cap < 0.98 || x.spent < prev.spent) return false;
      const net = x.gain - prev.gain - (x.spent - prev.spent);
      return net > Math.max(0, x.cur - prev.cur) + 1e-6;
    }).length;
    const gainDelta = cumulativeDelta(daily, 'gain', statKey);
    const spentDelta = cumulativeDelta(daily, 'spent', statKey);
    const discovered = daily.some(d => d.discovered && d.discovered[key]);
    const usable = spentDelta > 0 || peak / cap >= 0.02;
    resources[key] = {
      peak: r2(peak), cap: r2(cap), peakRatio: r2(peak / cap),
      producedDays, stallDays, wasteDays,
      gainDelta: r2(gainDelta), spentDelta: r2(spentDelta), usable, discovered,
    };
    if (wasteDays >= OVERFLOW_WASTE_DAYS) {
      issues.push(`${LABEL[key]} 贴顶仍进账 ${wasteDays} 天：产出被上限截断（溢出）`);
    }
    if (gainDelta > 0 && spentDelta <= 0 && producedDays === 0) {
      issues.push(`${LABEL[key]} 有产出却整章零余额、零消耗：供给没进玩法（断供）`);
    }
  }

  // 子玩法推动兜底：真实购买计数 + 各类子玩法计数（科技 / 遗物 / 裂隙强化 / 赛车 / 净化节点 / 异兽）。
  const first = daily[0] || {}, last = daily[days - 1] || {};
  const buyDelta = (Number(last.buys) || 0) - (Number(first.buys) || 0);
  const spFirst = first.subPlay || {}, spLast = last.subPlay || {};
  const subPlayDelta = {};
  for (const k of new Set([...Object.keys(spFirst), ...Object.keys(spLast)])) {
    subPlayDelta[k] = (Number(spLast[k]) || 0) - (Number(spFirst[k]) || 0);
  }
  const moved = Object.entries(subPlayDelta).filter(([, v]) => v > 0).map(([k]) => k);
  if (buyDelta <= 0 && moved.length === 0) {
    issues.push('本章没有真实购买、也没有子玩法计数增长：产出的子资源没推动任何玩法');
  }
  const sysErrors = Number(stats && stats.errors && stats.errors.length) || 0;
  if (sysErrors > 0) issues.push(`自动玩家脚本错误 ${sysErrors} 条`);
  if (pageErrors > 0) issues.push(`页面脚本错误 ${pageErrors} 条`);

  return { ok: issues.length === 0, issues, days, resources, subPlayDelta, buyDelta, moved };
}

/** 报告用的一行摘要。 */
export function healthSummary(h) {
  if (!h) return '无健康度数据';
  const eps = h.resources && h.resources.ep ? h.resources.ep : null;
  const tail = eps ? `EP峰值 ${eps.peakRatio}` : 'EP无上限口径';
  return `子资源健康 ${h.ok ? 'OK' : 'WARN'} · ${tail} · 购买Δ${h.buyDelta} · 子玩法+${(h.moved || []).length} 类`;
}
