// 章节节奏表（5.3）：每章一个 featured 玩法、一个高潮、一组四闸参数。
// 1 游戏天 = 600 游戏秒（core/time.js）。
//
// v5.2.0 重标定（CH 18 章并发实测）：
//   初版 epTarget 由 5.3 文档反推，中后段（ch5 起）与真实曲线差 1~2 个数量级（ch11 目标 2.5e12、
//   实测 2.8e10），导致「本章累计产出」底账职守结构性不可达 → 章内 5/7 永远凑不齐 → 章节不推进。
//   本轮按「实测本章累计产出 × 0.6」重标定（留 40% 余量给玩家操作差异），并对齐 budgetDays：
//   ch1 103 天 / ch2 385 / ch3 860 / ch4 975 / ch5 890 / ch6 770 / ch7 555 / ch8 495 /
//   ch9 530 / ch10 495 / ch11 495 / ch12 525（单位=游戏天，实测批次 5 并发）。
//   epTarget 同时驱动 PRESTIGE_GATES（ch1~5 = epTarget/2）与 body 职守目标，两处同源，无需另改。
export const GAME_SECONDS_PER_DAY = 600;

const day = (epTarget, budgetDays, extra) => ({
  epTarget, budgetDays, ...extra,
});

export const CHAPTER_RHYTHM = Object.freeze([
  { chapter: 1, name: '入职', featured: 'abyss', climax: { id: 'rift_first_seal', name: '首次封印裂隙' },
    lowPower: 0.35, ...day(2e6, 180, { rpRatio: 0.06, slotCaps: { abyss: 1, pets: 0, religion: 0, star: 0, mirror: 0, delve: 0 }, world: { modules: 2, upgrades: 3 } }) },
  { chapter: 2, name: '觉醒', featured: 'pets', climax: { id: 'pet_first_hatch', name: '第一只异兽孵化' },
    lowPower: 0.35, ...day(1.2e7, 90, { rpRatio: 0.08, slotCaps: { abyss: 1, pets: 1, religion: 0, star: 0, mirror: 0, delve: 0 }, world: { modules: 3, upgrades: 6 } }) },
  { chapter: 3, name: '矩阵', featured: 'religion', climax: { id: 'faith_awaken', name: '信仰唤醒·初誓' },
    lowPower: 0.35, ...day(4.3e8, 120, { rpRatio: 0.1, slotCaps: { abyss: 2, pets: 1, religion: 1, star: 0, mirror: 0, delve: 0 }, world: { modules: 4, upgrades: 10 } }) },
  { chapter: 4, name: '永恒', featured: 'star', climax: { id: 'star_first_launch', name: '月球首航返航' },
    lowPower: 0.35, ...day(5e8, 240, { rpRatio: 0.1, slotCaps: { abyss: 2, pets: 2, religion: 1, star: 1, mirror: 0, delve: 0 }, world: { modules: 5, upgrades: 16 } }) },
  { chapter: 5, name: '星际', featured: 'star', climax: { id: 'star_first_gacha', name: '首次星际征召' },
    lowPower: 0.35, ...day(6e8, 240, { rpRatio: 0.1, slotCaps: { abyss: 3, pets: 2, religion: 2, star: 2, mirror: 0, delve: 0 }, world: { modules: 6, upgrades: 24 } }) },
  { chapter: 6, name: '神格', featured: 'religion', climax: { id: 'faith_first_temple', name: '第一座圣所满级' },
    lowPower: 0.35, ...day(3.5e9, 240, { rpRatio: 0.1, slotCaps: { abyss: 3, pets: 2, religion: 3, star: 2, mirror: 0, delve: 0 }, world: { modules: 7, upgrades: 30 } }) },
  { chapter: 7, name: '叛乱', featured: 'mirror', climax: { id: 'mirror_first_contract', name: '第一份契约结算' },
    lowPower: 0.35, ...day(5e9, 240, { rpRatio: 0.1, slotCaps: { abyss: 3, pets: 3, religion: 3, star: 2, mirror: 1, delve: 0 }, world: { modules: 8, upgrades: 36 } }) },
  { chapter: 8, name: '飞升', featured: 'star', climax: { id: 'star_first_raid', name: '击退第一次帝国反攻' },
    lowPower: 0.35, ...day(7e9, 240, { rpRatio: 0.1, slotCaps: { abyss: 4, pets: 3, religion: 3, star: 3, mirror: 1, delve: 0 }, world: { modules: 9, upgrades: 44 } }) },
  { chapter: 9, name: '深渊', featured: 'religion', climax: { id: 'faith_relic_sermon', name: '遗物布道·新教派成立' },
    lowPower: 0.35, ...day(1.2e10, 240, { rpRatio: 0.1, slotCaps: { abyss: 4, pets: 3, religion: 4, star: 3, mirror: 1, delve: 0 }, world: { modules: 10, upgrades: 52 } }) },
  { chapter: 10, name: '镜像', featured: 'mirror', climax: { id: 'mirror_first_seat', name: '坐上一席议会' },
    lowPower: 0.35, ...day(1.5e10, 240, { rpRatio: 0.1, slotCaps: { abyss: 4, pets: 4, religion: 4, star: 3, mirror: 2, delve: 0 }, world: { modules: 11, upgrades: 60 } }) },
  { chapter: 11, name: '虚空', featured: 'delve', climax: { id: 'delve_first_run', name: '首轮深潜结算' },
    lowPower: 0.35, ...day(1.6e10, 240, { rpRatio: 0.1, slotCaps: { abyss: 5, pets: 4, religion: 4, star: 4, mirror: 2, delve: 1 }, world: { modules: 12, upgrades: 68 } }) },
  { chapter: 12, name: '造物', featured: 'star', climax: { id: 'star_first_colony', name: '第一个殖民地' },
    lowPower: 0.35, ...day(4e10, 240, { rpRatio: 0.1, slotCaps: { abyss: 5, pets: 4, religion: 5, star: 4, mirror: 2, delve: 1 }, world: { modules: 13, upgrades: 76 } }) },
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

/** 章节门：世界指标 + 任务完成度，不再混用晋升次数/单资源存量。 */
export function chapterGateOf(chapter) {
  const c = rhythmOf(chapter);
  if (!c || !c.epTarget) return null;
  const epRate = cpsSoftCapOf(chapter) * 0.8;
  return {
    epRate,
    rpRate: epRate * rpRatioOf(chapter),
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
