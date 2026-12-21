// 章节节奏表（5.3）：每章一个 featured 玩法、一个高潮、一组四闸参数。
// 1 游戏天 = 600 游戏秒（core/time.js）。
//
// v5.2.0 重标定（CH 18 章并发实测）：
//   初版 epTarget 由 5.3 文档反推，中后段（ch5 起）与真实曲线差 1~2 个数量级（ch11 目标 2.5e12、
//   实测 2.8e10），导致「本章累计产出」底账职守结构性不可达 → 章内 5/7 永远凑不齐 → 章节不推进。
//   epTarget 同时驱动 PRESTIGE_GATES（ch1~5 = epTarget/2）与 body 职守目标，两处同源。
//
// v5.2.6 章长校准（用户 12-12 口径：单章 8~10 现实天 × 6~8h 挂机 = 360~384 游戏天，中心 372）：
//   实测（ch1~5 段测续跑到 D372，2026-12-12）：五章没有一章能推进 —— 世界门要求 EP 速率是实测
//   CPS 的 8.8~25 倍。根因在公式，不在曲线：epRate = 0.8 × cpsSoftCap，而有效 CPS 走软闸
//   cap×raw/(raw+cap)，要达标等价于「原始 CPS ≥ 4 × cap = 4 × epTarget/(budgetDays × 600)」。
//   epTarget 按「长章总产出」标定后与 budgetDays 严重脱钩，门被抬到曲线之上一个量级。
//   同时 rpRate = epRate × rpRatio(0.06~0.1) 也不可达：RP 唯一实质来源是灵感工坊蒸馏
//   （450 EP/s → 0.15 RP/s，转化率 1/3000），抽象比例比真实转化率高 300 倍。
//   ⇒ 本轮把世界门的 EP 速率改成「每章实测参考值」：
//     · gateCps：0.8 × 该章 D372 实测 CPS 均值 → 门在 D330~372 之间打开；
//     · rpRate 退出章门（见 chapterGateOf 注释：按抽象比例高 300 倍、按真实转化率早期章又负担不起）；
//     · epTarget：2 × 实测 chEp@372 → PRESTIGE_GATES（epTarget/2）恰好在 D372 打开；
//     · budgetDays 不动：动了会压 cpsSoftCap（限速器），反而减速。
//   实测 chEp@372（v5.2.6 第一轮跑，单次）：ch1 2.04e7 / ch2 1.81e7 / ch3 9.08e7 / ch4 6.24e7 / ch5 1.26e8。
//   注意：同一章两次跑的 chEp@372 可差 1.6~2 倍（购买序列不同），所以 epTarget 只能算「方向正确」，
//   要定稿必须每章跑 3 次取中位；ch1(4.1e7)/ch4(1.3e8)/ch5(2.5e8) 是第二轮按实测回调后的值。
export const GAME_SECONDS_PER_DAY = 600;

const day = (epTarget, budgetDays, extra) => ({
  epTarget, budgetDays, ...extra,
});

export const CHAPTER_RHYTHM = Object.freeze([
  { chapter: 1, name: '入职', featured: 'abyss', climax: { id: 'rift_first_seal', name: '首次封印裂隙' },
    lowPower: 0.35, ...day(4.1e7, 180, { gateCps: 158, rpRatio: 0.06, slotCaps: { abyss: 1, pets: 0, religion: 0, star: 0, mirror: 0, delve: 0 }, world: { modules: 2, upgrades: 3 } }) },
  { chapter: 2, name: '觉醒', featured: 'pets', climax: { id: 'pet_first_hatch', name: '第一只异兽孵化' },
    lowPower: 0.35, ...day(3.5e7, 90, { gateCps: 81, rpRatio: 0.08, slotCaps: { abyss: 1, pets: 1, religion: 0, star: 0, mirror: 0, delve: 0 }, world: { modules: 3, upgrades: 6 } }) },
  { chapter: 3, name: '矩阵', featured: 'religion', climax: { id: 'faith_awaken', name: '信仰唤醒·初誓' },
    lowPower: 0.35, ...day(1.7e8, 120, { gateCps: 762, rpRatio: 0.1, slotCaps: { abyss: 2, pets: 1, religion: 1, star: 0, mirror: 0, delve: 0 }, world: { modules: 4, upgrades: 10 } }) },
  { chapter: 4, name: '永恒', featured: 'star', climax: { id: 'star_first_launch', name: '月球首航返航' },
    lowPower: 0.35, ...day(1.3e8, 240, { gateCps: 737, rpRatio: 0.1, slotCaps: { abyss: 2, pets: 2, religion: 1, star: 1, mirror: 0, delve: 0 }, world: { modules: 5, upgrades: 16 } }) },
  { chapter: 5, name: '星际', featured: 'star', climax: { id: 'star_first_gacha', name: '首次星际征召' },
    lowPower: 0.35, ...day(2.5e8, 240, { gateCps: 794, rpRatio: 0.1, slotCaps: { abyss: 3, pets: 2, religion: 2, star: 2, mirror: 0, delve: 0 }, world: { modules: 6, upgrades: 24 } }) },
  // v5.2.10（12-13 ch6 实锤）：补 gateCps —— 本表 epTarget(3.5e9) 从未按实测标定，
  //   缺 gateCps 时章门回退到 0.8 × cpsSoftCap = 0.8 × 3.5e9/(240×600) ≈ 19,444 cps，
  //   而 ch6 实测 cps 只有 1.3k(D100) → 3.4k(D350) → 4.0k(D450)，结构性不可达
  //   （D500 仍 advancedDay=null）。gateCps = 0.8 × D372 实测 cps ≈ 2,700：
  //   既保留「产量真的到位」的意义，又不把玩家卡在数学门外面。
  { chapter: 6, name: '神格', featured: 'religion', climax: { id: 'faith_first_temple', name: '第一座圣所满级' },
    lowPower: 0.35, ...day(3.5e9, 240, { gateCps: 2700, rpRatio: 0.1, slotCaps: { abyss: 3, pets: 2, religion: 3, star: 2, mirror: 0, delve: 0 }, world: { modules: 7, upgrades: 30 } }) },
  // v5.2.11（12-13）：ch7~12 与 ch6 同病——本表 epTarget 未按实测标定，缺 gateCps 时章门回退
  //   0.8 × cpsSoftCap = 0.8 × 5e9/(240×600) ≈ 27,778 cps，而实测 cps 只有 3~6K，
  //   结构性不可达（老报告 ch7 advancedDay=null）。
  //   本轮定调：**章门只负责「别让玩家通关得太离谱」，节奏交给两条 chEp 产量闸**。
  //   所以 gateCps 取偏保守（≈0.5 × 实测 D372 cps），保证 D330~372 之间一定能开，
  //   不成为数学墙；真正的推进日由职守里的 chEp 闸决定（见 data/tasks.js ch7 注释）。
  { chapter: 7, name: '叛乱', featured: 'mirror', climax: { id: 'mirror_first_contract', name: '第一份契约结算' },
    lowPower: 0.35, ...day(5e9, 240, { gateCps: 3000, rpRatio: 0.1, slotCaps: { abyss: 3, pets: 3, religion: 3, star: 2, mirror: 1, delve: 0 }, world: { modules: 8, upgrades: 36 } }) },
  { chapter: 8, name: '飞升', featured: 'star', climax: { id: 'star_first_raid', name: '击退第一次敌方卷土重来' },
    lowPower: 0.35, ...day(7e9, 240, { gateCps: 5000, rpRatio: 0.1, slotCaps: { abyss: 4, pets: 3, religion: 3, star: 3, mirror: 1, delve: 0 }, world: { modules: 9, upgrades: 44 } }) },
  { chapter: 9, name: '深渊', featured: 'religion', climax: { id: 'faith_relic_sermon', name: '遗物布道·新教派成立' },
    lowPower: 0.35, ...day(1.2e10, 240, { gateCps: 6000, rpRatio: 0.1, slotCaps: { abyss: 4, pets: 3, religion: 4, star: 3, mirror: 1, delve: 0 }, world: { modules: 10, upgrades: 52 } }) },
  { chapter: 10, name: '镜像', featured: 'mirror', climax: { id: 'mirror_first_seat', name: '坐上一席议会' },
    lowPower: 0.35, ...day(1.5e10, 240, { gateCps: 7000, rpRatio: 0.1, slotCaps: { abyss: 4, pets: 4, religion: 4, star: 3, mirror: 2, delve: 0 }, world: { modules: 11, upgrades: 60 } }) },
  { chapter: 11, name: '虚空', featured: 'delve', climax: { id: 'delve_first_run', name: '首轮深潜结算' },
    lowPower: 0.35, ...day(1.6e10, 240, { gateCps: 8000, rpRatio: 0.1, slotCaps: { abyss: 5, pets: 4, religion: 4, star: 4, mirror: 2, delve: 1 }, world: { modules: 12, upgrades: 68 } }) },
  { chapter: 12, name: '造物', featured: 'star', climax: { id: 'star_first_colony', name: '第一个殖民地' },
    lowPower: 0.35, ...day(4e10, 240, { gateCps: 10000, rpRatio: 0.1, slotCaps: { abyss: 5, pets: 4, religion: 5, star: 4, mirror: 2, delve: 1 }, world: { modules: 13, upgrades: 76 } }) },
  // 13~18 章：5.3 不落地排期，保留 legacy 标记，等章节重做时再补
  { chapter: 13, name: '契约', legacy: true },
  { chapter: 14, name: '战争', legacy: true },
  { chapter: 15, name: '和平', legacy: true },
  { chapter: 16, name: '新生', legacy: true },
  { chapter: 17, name: '全知', legacy: true },
  { chapter: 18, name: '超越', legacy: true },
]);

// 章节仓储：软上限按本章 EP 目标的比例派生，避免每章手填绝对数值。
const CAP_SOFT_RATIO = 0.15;
const CAP_CEILING_RATIO = 0.5;

export const CHAPTER_BY_ID = Object.freeze(
  Object.fromEntries(CHAPTER_RHYTHM.map(c => [c.chapter, c])),
);

export function rhythmOf(chapter) {
  return CHAPTER_BY_ID[Number(chapter)] || null;
}

/** 源闸：有效 CPS = cap × raw / (raw + cap)，cap 由本章 EP 目标与预算天数反推。 */
export function cpsSoftCapOf(chapter) {
  const c = rhythmOf(chapter);
  if (!c || !c.epTarget || !c.budgetDays) return Infinity;
  return c.epTarget / (c.budgetDays * GAME_SECONDS_PER_DAY);
}

/** 转化闸：某玩法在本章允许的槽位数量。 */
export function slotCapOf(gameplayId, chapter) {
  const c = rhythmOf(chapter);
  return c?.slotCaps?.[gameplayId] ?? 0;
}

export function capSoftOf(chapter) {
  const c = rhythmOf(chapter);
  return c?.epTarget ? c.epTarget * CAP_SOFT_RATIO : Infinity;
}

export function capCeilingOf(chapter) {
  const c = rhythmOf(chapter);
  return c?.epTarget ? c.epTarget * CAP_CEILING_RATIO : Infinity;
}

export function rpRatioOf(chapter) {
  return rhythmOf(chapter)?.rpRatio ?? 0.1;
}

/** 章节门：世界指标 + 任务完成度，不再混用晋升次数/单资源存量。
 *  v5.2.6：速率门改读每章实测参考值——
 *    · epRate = gateCps（0.8 × 本章 D372 实测 CPS）；没有 gateCps 的章沿用旧式 0.8 × 软闸 cap。
 *    · rpRate 退出章门（= 0）：RP 唯一实质来源是灵感工坊蒸馏（450 EP/s → 0.15 RP/s），
 *      按旧 rpRatio(0.06~0.1) 设门比真实转化率高 300 倍；即使按真实转化率折算，ch2~ch5 也
 *      负担不起 450 EP/s 的蒸馏（实测全章 RP 产出 0.004~0.007/s）——用 RP 速率当章门，
 *      任何早期章都不可达。研究点节奏交回它自己的经济（工坊 / 项目 / 神谕所）门控。
 *      rpRatio 仍保留给 resourceBudget.rpRateFromEp 的预算推演用。
 */
export function chapterGateOf(chapter) {
  const c = rhythmOf(chapter);
  if (!c || !c.epTarget) return null;
  const epRate = Number(c.gateCps) > 0 ? c.gateCps : cpsSoftCapOf(chapter) * 0.8;
  return {
    epRate,
    rpRate: 0,
    worldModules: c.world.modules,
    worldUpgrades: c.world.upgrades,
    tasks: '5/7',
  };
}

export function validateChapterRhythm() {
  const errors = [];
  const seen = new Set();
  for (const c of CHAPTER_RHYTHM) {
    if (seen.has(c.chapter)) errors.push(`第 ${c.chapter} 章重复`);
    seen.add(c.chapter);
    if (c.legacy) continue;
    if (!c.featured) errors.push(`第 ${c.chapter} 章缺少 featured`);
    if (!c.climax?.id) errors.push(`第 ${c.chapter} 章缺少高潮`);
    if (!(c.budgetDays > 0)) errors.push(`第 ${c.chapter} 章预算天数非法`);
    if (!(c.epTarget > 0)) errors.push(`第 ${c.chapter} 章 EP 目标非法`);
    if (c.chapter !== 1 && c.featured === 'abyss') errors.push(`第 ${c.chapter} 章把常驻深渊排成 featured`);
    for (const [g, n] of Object.entries(c.slotCaps || {})) {
      if (!Number.isInteger(n) || n < 0) errors.push(`第 ${c.chapter} 章 ${g} 槽位数非法`);
    }
  }
  for (let ch = 1; ch <= 12; ch++) if (!seen.has(ch)) errors.push(`缺少第 ${ch} 章节奏`);
  return errors;
}
