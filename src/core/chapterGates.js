// v4.2.0：章节解锁门禁单一真源——「一章一个新模块」的门禁侧实现。
// 无 state.js 依赖（避免 state.js → 本模块 → state.js 循环）：所有函数显式传 state。
// 设计原则（见 docs/方案-章节模块绑定-v4.2.md）：
//   ① 入口早开、章节给实质：P0~P9 天数门控继续管 tab 入口，本模块只在「实质功能」上 AND 叠加章节门禁。
//   ② 老玩家零回退：S.chapter 已过该章 → 判定恒 true（S.chapter 跨转生不回退，天然跨晋升保留）。
//   ③ 晋升绝不加门禁：第 4 章 cond(es>0) 依赖晋升先可用，加门禁即死锁。
//   ④ 无死数据：每个门禁 id 必须有真实消费点。

/** 主线章节号（权威下限 = S.chapter）。变体章（如 6A）取数字部分；无 state 时按 1。 */
export function chapterNumOf(state) {
  const raw = String((state && state.chapter) || '1');
  const n = parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

/** 章节门禁：当前章 ≥ n 即放行（老玩家零回退）。 */
export function chapterAtLeast(n, state) {
  return chapterNumOf(state) >= n;
}

// 门禁 id → 所需章节。所有模块门禁统一读这里，避免散落硬编码。
// 5.3：门禁从 14 个子功能 id 收敛为 6 个玩法 id（玩法内部的子功能章号见 SUB_CHAPTERS）。
//   老档零回退仍由 chapterAtLeast（S.chapter 已过即放行）保证。
export const CHAPTER_GATES = Object.freeze({
  abyss: 1,     // 常驻玩法：裂隙 / 探采 / 遗物
  pets: 2,      // 异兽
  religion: 3,  // 宗教（含政策 / 超验等子功能）
  star: 4,      // 星际（含星图 / 远征 / 殖民 / 战争线）
  mirror: 7,    // 镜像三件套
  delve: 11,    // 深潜
});

// 子功能章号：不再作为独立门禁，只供玩法内部判定与文案取数（5.3 §4.2）。
export const SUB_CHAPTERS = Object.freeze({
  relics: 1, policy: 3, transcend: 6, eternals: 6,
  resonance: 5, starchart: 4, expedition: 12,
  mirrorwar: 8, mirrorcouncil: 9,
});

// v2.3.0：门禁 id 白名单——供 access 策略表与测试校验「章节引用必须存在」。
export const GATE_IDS = Object.freeze(Object.keys(CHAPTER_GATES));

// 未知 id 的一次性告警（同一会话只报一次，避免每帧刷屏）。
let _unknownGateWarned = null;

/**
 * 按 id 判定门禁。
 * v2.3.0 起**未知 id 恒 false（fail-closed）**：旧实现返回 true，任何拼错/已删的 gate id
 * 都会静默放行——正是「集市挂错轴」那类 bug 的温床。拼错现在会被立刻发现（并 console.warn 一次）。
 */
export function gateOpen(id, state) {
  const n = CHAPTER_GATES[id];
  if (n === undefined) {
    if (_unknownGateWarned !== id) {
      _unknownGateWarned = id;
      if (typeof console !== 'undefined' && console.warn) {
        console.warn(`[chapterGates] 未知门禁 id「${id}」——按未开放处理（fail-closed）。请检查拼写或在 CHAPTER_GATES 注册。`);
      }
    }
    return false;
  }
  return chapterAtLeast(n, state);
}

/** 门禁对应章节号；未注册返回 null（UI 文案用，避免 `第 undefined 章`）。 */
export function gateChapter(id) {
  const n = CHAPTER_GATES[id];
  return n === undefined ? null : n;
}

/** 门禁的展示文案：`第 7 章`；未注册返回空串（调用方自行兜底）。 */
export function gateChapterText(id) {
  const n = gateChapter(id);
  return n === null ? '' : `第 ${n} 章`;
}

// ---- v4.2 数据清洗（用户反馈①：宗教第一章就解锁 = 旧档 _religionHintSeen + 当前章 < 4）----
// 旧档的 _religionHintSeen 是「曾满足粮仓/RP 条件」的持久标记，会让宗教 tab 在首章常驻显示。
// v4.2 起宗教实质功能改走章节门禁；该标记失去意义且会与新门禁冲突，版本更新时一次性清除。
// 同族清洗项统一登记在此，供 load() 迁移钩子调用（不改 SAVE_VERSION，走独立 _upgradeVer 标记）。
export const UPGRADE_VER = 2; // 数据清洗版本号（与 SAVE_VERSION 解耦，专管「版本更新时一次性清洗」）

export function runUpgrades(data) {
  const from = data._upgradeVer || 0;
  if (from >= UPGRADE_VER) return data;
  // v4.2：清掉宗教早解锁残留标记——此后宗教入口只由章节门禁 + 真实解锁态决定。
  if (data._religionHintSeen) delete data._religionHintSeen;
  // v5.3：星尘 5→3——voidmite/dmite/plasma 1:1 合并为 voidcrystal。
  if (data.starRes && typeof data.starRes === 'object') {
    const legacy = ['voidmite', 'dmite', 'plasma'];
    let merged = 0;
    for (const key of legacy) {
      if (Number.isFinite(data.starRes[key])) merged += data.starRes[key];
      delete data.starRes[key];
    }
    if (merged > 0) data.starRes.voidcrystal = (data.starRes.voidcrystal || 0) + merged;
  }
  data._upgradeVer = UPGRADE_VER;
  return data;
}
