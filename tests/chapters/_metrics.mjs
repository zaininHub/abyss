// 分章节测试体系 · 报告口径（v4.4.0）
//
// 背景：旧报告只回答「预算区间是否命中」，但 v2.7.0 起用户关注的是三个体验问题：
//   ① 数值：跨局资源增量是否合理（预算表负责）；
//   ② 真实天数：一个真人每天玩 0.5/1/2 小时，这一章要花几个现实天；
//   ③ 可玩性 / 故事线：本章新开的系统是否真的被玩到，章节是否按叙事顺序推进。
//
// 本模块只做纯函数换算与查表，不碰浏览器、不读存档；run-range.mjs 把页面读到的
// content 采样传进来，v440 单测锁死换算与覆盖表。
//
// 时间真源：src/core/time.js MS_PER_DAY=600000 → 1 游戏天 = 10 分钟现实时间。

/** 1 游戏天对应的现实分钟数（与 time.js MS_PER_DAY 同源，测试断言锁死）。 */
export const REAL_MINUTES_PER_GAME_DAY = 10;

/** 真人每天游玩时长 → 每天推进的游戏天数（v2.7.0 用户口径：1 小时/天 = 6 游戏天）。 */
export const REAL_DAY_CADENCES = Object.freeze({
  // v4.4.6：用户口径改为「一天 6~8 小时，5~7 现实天一章」——36~48 游戏天/现实天。
  light6: { label: '6 小时/天', gameDaysPerRealDay: 36 },
  heavy8: { label: '8 小时/天', gameDaysPerRealDay: 48 },
  // 放置游戏的另一种口径——游戏 24 小时挂着，1 现实天 = 24h = 144 游戏天。
  idle: { label: '24 小时挂机', gameDaysPerRealDay: 144 },
});

/**
 * 设计目标（用户 2026-12-12 口径）：一天 6~8 小时挂机 → 每章 8~10 现实天。
 *   矩形口径 48~80h 过宽，取对角口径：8 天 × 8h = 64h = 384 天、10 天 × 6h = 60h = 360 天
 *   → 目标带 360~384 游戏天（中心 372）。旧的 330~400 与「5~7 现实天」注释一并作废。
 *   第 1 章看解锁量（新手内容量最大、允许更宽），下界放到 300 天。
 */
export const TARGET_GAME_DAYS = Object.freeze([360, 384]);
export function chapterTarget(chapter) {
  return Number(chapter) === 1 ? [300, 384] : TARGET_GAME_DAYS;
}

/**
 * 游戏天 → 真实时长 / 现实天数。
 * @param {number} gameDays 本章消耗的游戏天数
 * @returns {{gameDays:number, realMinutes:number, realHours:number, realDays:object, targetGameDays:number[], pacing:string}}
 */
export function realTimeMetrics(gameDays, chapter = 0) {
  const d = Math.max(0, Number(gameDays) || 0);
  const minutes = d * REAL_MINUTES_PER_GAME_DAY;
  const realDays = {};
  for (const [key, c] of Object.entries(REAL_DAY_CADENCES)) {
    realDays[key] = +(d / c.gameDaysPerRealDay).toFixed(1);
  }
  const [lo, hi] = chapterTarget(chapter);
  const pacing = d < lo ? 'fast' : d > hi ? 'slow' : 'ok';
  return { gameDays: d, realMinutes: minutes, realHours: +(minutes / 60).toFixed(1),
    realDays, targetGameDays: [lo, hi], pacing };
}

/**
 * 章节「本章新开什么系统」的覆盖表（前 7 章为主；后续章只登记标题，避免假阴性）。
 * required = 该章叙事/机制上的主角，自动玩家没覆盖到就记 missing（只告警，不 FAIL）；
 * optional = 同章可玩但不强求。
 * 依据：src/core/chapterGates.js 的门禁重排 + chapters.js 的 desc + v2.7.0 节奏校准注释。
 */
export const CHAPTER_FOCUS = Object.freeze({
  1: { name: '入职', required: [], optional: ['relic'] },
  2: { name: '觉醒', required: ['prestige', 'pet'], optional: ['tech'] },
  3: { name: '矩阵', required: ['religion', 'policy'], optional: ['building'] },
  4: { name: '永恒', required: ['starChart', 'esEarned'], optional: ['relic', 'vehicle'] },
  5: { name: '星际', required: ['expedition', 'resonance'], optional: ['crossroad'] },
  6: { name: '神格', required: ['eternal'], optional: ['transcend'] },
  // v5.2.11（12-13 ch7 校准）：集市已在 v5.3 删除（core/devCheat.js 原话「集市删除后不再有
  //   按章开放的 PP 买断模块」），覆盖表却仍把 `bazaar` 记成第 7/8 章必覆盖项 →
  //   自动玩家永远「缺 bazaar」，纯假阴性。删掉 bazaar 相关判据，保留 mirror/prestige15。
  7: { name: '叛乱', required: ['mirror'], optional: ['prestige15'] },
  // v4.6.19：8~18 章同样是「新玩法章」，必须能报出覆盖——此前表只到 7，报告恒为 0/0。
  8: { name: '飞升', required: ['mirror'], optional: ['eternal'] },
  9: { name: '深渊', required: ['eternal', 'mirrorTech'], optional: ['delve'] },
 10: { name: '镜像', required: ['council'], optional: [] },
 11: { name: '虚空', required: ['es150'], optional: ['eternal3'] },
 // v5.2.11：ch12 的 featured 是 star（殖民地/星系），旧表却把 delve 记成必覆盖（v5.3 前的遗留）。
  //   （`isCovered` 没有 'star' 这个键，required 写 star 只会永远「缺 star」。用 starChart。）
  12: { name: '造物', required: ['starChart'], optional: ['expedition', 'delve'] },
 13: { name: '契约', required: [], optional: [] },
 14: { name: '战争', required: ['mirrorTech'], optional: [] },
 15: { name: '和平', required: ['faith60'], optional: [] },
 16: { name: '新生', required: ['faith60'], optional: [] },
 17: { name: '全知', required: ['faith90'], optional: [] },
 18: { name: '超越', required: ['esEarned'], optional: ['endgame'] },
});

/** 覆盖判据：content 是页面侧 __stats.content 采样（见 _player.mjs），字段缺失按未覆盖处理。 */
export function coverageFor(chapter, content = {}) {
  const focus = CHAPTER_FOCUS[chapter];
  if (!focus) return { required: [], covered: [], missing: [], optionalMissing: [] };
  const covered = [];
  const missing = [];
  for (const key of focus.required) {
    if (isCovered(key, content)) covered.push(key); else missing.push(key);
  }
  const optionalMissing = (focus.optional || []).filter(key => !isCovered(key, content));
  return { required: focus.required.slice(), covered, missing, optionalMissing };
}

/** 单系统覆盖判据（纯布尔，页面字段缺失不抛错）。 */
export function isCovered(key, c = {}) {
  switch (key) {
    case 'prestige': return (c.maxPrestige || 0) >= 1;
    case 'pet': return (c.pets || 0) >= 1 || (c.petsEver || 0) >= 1; // 曾养过即算内容可达（晋升会清宠物）
    case 'religion': return !!c.religion;
    case 'policy': return (c.policyPicks || 0) >= 1;
    case 'building': return (c.unlockedBuildings || 0) >= 1;
    case 'starChart': return (c.expeditionsDone || 0) >= 1;
    case 'expedition': return (c.expeditionsDone || 0) >= 8;
    case 'esEarned': return (c.maxEs || 0) > 0;
    case 'resonance': return !!c.resonanceEnabled;
    case 'relic': return (c.relics || 0) >= 1;
    case 'vehicle': return (c.vehicles || 0) >= 1;
    case 'eternal': return (c.eternals || 0) >= 1;
    case 'transcend': return (c.transcendLevel || 0) >= 1;
    case 'bazaar': return (c.bazaarTrades || 0) >= 1;
    case 'mirror': return !!c.mirrorContract;
    case 'crossroad': return c.crossroad === 'open';
    // v4.6.19：8~18 章的中期系统判据
    case 'mirrorTech': return (c.mirrorTech || 0) >= 1;
    case 'council': return !!c.council;
    case 'delve': return (c.delveXp || 0) > 0;
    case 'es150': return (c.maxEs || 0) >= 150;
    case 'eternal3': return (c.eternals || 0) >= 3;
    case 'bazaar10': return (c.bazaarTrades || 0) >= 10;
    case 'bazaar15': return (c.bazaarTrades || 0) >= 15;
    case 'faith60': return (c.faith || 0) >= 60;
    case 'faith90': return (c.faith || 0) >= 90;
    case 'prestige15': return (c.maxPrestige || 0) >= 15;
    case 'endgame': return (c.riftsSealed || 0) >= 8;
    default: return false;
  }
}

/**
 * 故事线一致性：只校验「真实按章推进 + 没有跳章 + 主线 id 正确 + 有叙事事件」。
 * v2.8.0 的事件池没有 chapter 字段，故不能拿事件去对章；硬编故事线断言只会假阴性。
 * @param {number} chapter 本次试玩的起始章
 * @param {object} endSnapshot 晋升结算后的跨局快照
 * @param {number} eventsSeen 本章触发的事件数（页面侧统计）
 */
export function storylineCheck(chapter, endSnapshot = {}, eventsSeen = 0, chaptersSeen = null) {
  const now = Number(endSnapshot.chapter) || 0;
  const expected = chapter + 1;
  const advanced = now >= expected;
  // v4.4.8：只有「从没进过第 n+1 章」才算跳章。跑完目标章后继续游玩进入 n+2
  //   （如 ch5 完成于 240 天、之后 20 天的第 7 章门槛也满足 → 259 天进入第 7 章）
  //   属于正常连续推进，不是叙事断裂——旧判据只看终态章号，会把它误报成 skipped。
  const seen = Array.isArray(chaptersSeen) ? chaptersSeen.map(v => String(v)) : null;
  const passedThrough = seen ? seen.includes(String(expected)) : true;
  // v5.2.14：第 13 章起只有 LEGACY 单条职守（内容未做，任务达成即刻满足），
  //   「一天连推多章」是**内容缺口**而不是叙事断裂——本章（第 12 章）自己的推进日
  //   已被 pacing 单独判定，这里不重复记 WARN，否则末章的结论会被 post-game 噪声污染。
  const DESIGNED_LAST = 12;
  const beyondDesign = expected > DESIGNED_LAST;
  const skipped = !beyondDesign && now > expected && !passedThrough;
  const id = String(endSnapshot.storyline || 'default');
  const name = CHAPTER_FOCUS[chapter] ? CHAPTER_FOCUS[chapter].name : `第 ${chapter} 章`;
  const nextName = CHAPTER_FOCUS[expected] ? CHAPTER_FOCUS[expected].name : `第 ${expected} 章`;
  return {
    storylineId: id,
    chapter: now,
    expectedChapter: expected,
    advanced,
    skipped,
    eventsSeen: Number(eventsSeen) || 0,
    headline: `${name} → ${nextName}`,
    // 跳章属于叙事断裂（自动玩家有时一天推进多章）；只告警，预算校验仍按 passed 判定。
    // v4.5.2：第 5 章岔路口立誓后会切到故事线分支（storyline 变为 line_order / line_xxx，
    //   章号按变体表继续 6A/7A），这是设计内的「分支叙事」，不是脱离故事线，故同样判 ok。
    ok: advanced && !skipped && (id === 'default' || /^line_/.test(id)),
  };
}

/**
 * 汇总一章的体验指标（报告 metrics 字段）。
 * @param {object} opt
 * @param {number} opt.chapter 起始章
 * @param {number} opt.daysUsed 本章消耗的游戏天
 * @param {number} [opt.advancedDay] 推进到下一章发生在第几天
 * @param {object} [opt.content] 页面侧 __stats.content
 * @param {object} [opt.endSnapshot] 晋升结算后的跨局快照
 * @param {object} [opt.stats] 自动玩家统计器
 * @param {object} [opt.health] {buyFails, flowErrors, sysErrors, panelErrs, pageErrors}
 */
export function buildMetrics({
  chaptersSeen = null, chapter, daysUsed, advancedDay = null, content = {}, endSnapshot = {},
  stats = {}, health = {} } = {}) {
  const rt = realTimeMetrics(daysUsed, chapter);
  const cover = coverageFor(chapter, content);
  const story = storylineCheck(chapter, endSnapshot, content.eventsSeen, chaptersSeen);
  const gameTicks = Math.max(1, (daysUsed || 0) * 60); // v4.4.0：1 游戏日 = 60 tick（10s/tick）
  const capStalls = stats.capStalls || 0;
  const playability = {
    totalBuys: content.totalBuys || endSnapshot.totalBuys || 0,
    totalClicks: content.totalClicks || endSnapshot.totalClicks || 0,
    projectsDone: content.projectsDone || endSnapshot.projectsDone || 0,
    prestiges: stats.prestiges || 0,
    aiAssistants: content.aiAssistants || 0,
    aiActions: content.aiActions || 0,
    capStallRatio: +(capStalls / gameTicks).toFixed(4),
    buyFails: health.buyFails || 0,
    flowErrors: health.flowErrors || 0,
    sysErrors: health.sysErrors || 0,
    panelErrs: health.panelErrs || 0,
    pageErrors: health.pageErrors || 0,
    content: {
      techs: content.techCount || 0,
      buildings: content.unlockedBuildings || 0,
      pets: content.pets || 0,
      policies: content.policyPicks || 0,
      expeditionsDone: content.expeditionsDone || 0,
      eternals: content.eternals || 0,
      relics: content.relics || 0,
      vehicles: content.vehicles || 0,
      hatchLv: content.ptHatchLv || 1,
      resonance: !!content.resonanceEnabled,
    },
  };
  // v4.6.20：健康度单列——推演不报错不等于产品没坏（真实事故：crew 面板每秒 ReferenceError，
  // 推演照跑、章节照过，但班组 UI 全是旧的）。sysErrors/panelErrs/pageErrors 必须为零才算健康。
  const issues = [];
  if (playability.sysErrors) issues.push(`sysErrors=${playability.sysErrors}`);
  if (playability.panelErrs) issues.push(`panelErrs=${playability.panelErrs}`);
  if (playability.pageErrors) issues.push(`pageErrors=${playability.pageErrors}`);
  if (playability.flowErrors) issues.push(`flowErrors=${playability.flowErrors}`);
  if (playability.capStallRatio > 0.5) issues.push(`capStall=${playability.capStallRatio}`);
  return {
    pacing: { ...rt, advancedDay },
    playability,
    health: { ok: issues.length === 0, issues },
    storyline: story,
    coverage: cover,
  };
}
