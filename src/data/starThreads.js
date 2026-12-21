// v5.0 星际线程池（抽卡产物）。
// 设计约束：
//   ① 3★ 只出资源卡，永远不新增线程——避免线程数量爆炸；
//   ② 4★ / 5★ 才出线程，归属四条星际线路之一；
//   ③ 线程只消耗 CPS、只产出「线路进度」，不产出任何大世界资源。
// 线程等级 1~10；重复 → 共鸣（上限 6）。

export const STAR_THREADS = Object.freeze([
  // ===== 5★ =====
  { id: 'st_luke',    name: '卢克·天行者', rarity: 5, line: 'explore', icon: '🌟', output: 1.2, cps: 0.05, mood: '正常', desc: '原力与你同在：远征产线核心' },
  { id: 'st_leia',    name: '莱娅·奥加纳', rarity: 5, line: 'explore', icon: '👑', output: 1.1, cps: 0.05, mood: '正常', desc: '义军外交官，善于组织远航' },
  { id: 'st_han',     name: '汉·索罗',     rarity: 5, line: 'fleet',   icon: '🚀', output: 1.2, cps: 0.05, mood: '正常', desc: '千年隼号船长，舰队机动大师' },
  { id: 'st_ackbar',  name: '阿克巴上将',  rarity: 5, line: 'fleet',   icon: '🐟', output: 1.1, cps: 0.05, mood: '正常', desc: '义军舰队司令，擅长以弱胜强' },
  { id: 'st_vader',   name: '达斯·维达',   rarity: 5, line: 'war',     icon: '🖤', output: 1.3, cps: 0.05, mood: '高效', desc: '帝国黑暗尊主，战争线核心' },
  { id: 'st_palpatine', name: '帕尔帕廷',  rarity: 5, line: 'war',     icon: '⚡', output: 1.2, cps: 0.05, mood: '高效', desc: '银河帝国皇帝，掌控星区' },
  { id: 'st_thrawn',  name: '索龙元帅',    rarity: 5, line: 'tech',    icon: '🧠', output: 1.2, cps: 0.05, mood: '正常', desc: '帝国最杰出的战略家与科学家' },
  { id: 'st_obiwan',  name: '欧比旺·克诺比', rarity: 5, line: 'tech',  icon: '🔷', output: 1.1, cps: 0.05, mood: '正常', desc: '绝地大师，跃迁理论导师' },

  // ===== 4★ =====
  { id: 'st_wedge',   name: '韦奇·安蒂列斯', rarity: 4, line: 'fleet',   icon: '✈️', output: 0.6, cps: 0.02, mood: '正常', desc: '义军王牌飞行员' },
  { id: 'st_lando',   name: '兰多·卡瑞辛',   rarity: 4, line: 'fleet',   icon: '🎲', output: 0.6, cps: 0.02, mood: '正常', desc: '云城管理员，擅长贸易与补给' },
  { id: 'st_hera',    name: '赫拉·辛杜拉',   rarity: 4, line: 'fleet',   icon: '🛩️', output: 0.6, cps: 0.02, mood: '正常', desc: '幽灵号舰长' },
  { id: 'st_mon',     name: '蒙·莫思马',     rarity: 4, line: 'explore', icon: '🏛️', output: 0.6, cps: 0.02, mood: '正常', desc: '义军同盟政治领袖' },
  { id: 'st_cassian', name: '卡西安·安多',   rarity: 4, line: 'explore', icon: '🕵️', output: 0.6, cps: 0.02, mood: '正常', desc: '情报官，擅长隐秘航线' },
  { id: 'st_jyn',     name: '琴·厄索',       rarity: 4, line: 'explore', icon: '💎', output: 0.6, cps: 0.02, mood: '正常', desc: '盗取死星图纸的工程师' },
  { id: 'st_ahsoka',  name: '阿索卡·塔诺',   rarity: 4, line: 'war',     icon: '🧡', output: 0.6, cps: 0.02, mood: '正常', desc: '前绝地学徒，战场先锋' },
  { id: 'st_maul',    name: '达斯·摩尔',     rarity: 4, line: 'war',     icon: '🔴', output: 0.6, cps: 0.02, mood: '正常', desc: '西斯刺客' },
  { id: 'st_dooku',   name: '杜库伯爵',      rarity: 4, line: 'war',     icon: '🗡️', output: 0.6, cps: 0.02, mood: '正常', desc: '分离主义领袖' },
  { id: 'st_rex',     name: '雷克斯上尉',    rarity: 4, line: 'war',     icon: '🪖', output: 0.6, cps: 0.02, mood: '正常', desc: '克隆人指挥官' },
  { id: 'st_galen',   name: '盖伦·厄索',     rarity: 4, line: 'tech',    icon: '🔬', output: 0.6, cps: 0.02, mood: '正常', desc: '死星核心工程师' },
  { id: 'st_boba',    name: '波巴·费特',     rarity: 4, line: 'fleet',   icon: '🪖', output: 0.6, cps: 0.02, mood: '正常', desc: '银河系最危险的赏金猎人' },
]);

export const STAR_THREAD_BY_ID = Object.fromEntries(STAR_THREADS.map(t => [t.id, t]));
export const FIVE_STAR_THREADS = STAR_THREADS.filter(t => t.rarity === 5);
export const FOUR_STAR_THREADS = STAR_THREADS.filter(t => t.rarity === 4);

// 3★ 资源卡：只补资源，不出线程。深空抽卡即使不出线程也有收益。
// v5.0 图册：tier 仅用于「资源」类收录最高级物品的排序（1 小份 / 2 大份），不影响抽卡概率。
export const STAR_RESOURCE_CARDS = Object.freeze([
  { id: 'sr_core_s',  name: '星核残片',   icon: '🧩', tier: 1, item: 'core',    itemName: '星核',   starCore: 6,  desc: '少量星核' },
  { id: 'sr_core_m',  name: '星核结晶',   icon: '💠', tier: 2, item: 'core',    itemName: '星核',   starCore: 12, desc: '较多星核' },
  { id: 'sr_cps_s',   name: '燃料补给',   icon: '⛽', tier: 1, item: 'cps',     itemName: '燃料',   cps: 60,      desc: '星际燃料 CPS' },
  { id: 'sr_cps_m',   name: '燃料罐',     icon: '🛢️', tier: 2, item: 'cps',     itemName: '燃料',   cps: 150,     desc: '大量星际燃料 CPS' },
  { id: 'sr_dust',    name: '星尘袋',     icon: '✨', tier: 1, item: 'dust',    itemName: '星尘',   starRes: { key: 'stardust', n: 80 }, desc: '星尘' },
  { id: 'sr_void',    name: '虚空结晶笼', icon: '🦠', tier: 1, item: 'voidcrystal', itemName: '虚空结晶', starRes: { key: 'voidcrystal', n: 40 }, desc: '虚空结晶' },
  { id: 'sr_dmite',   name: '虚空结晶矿', icon: '🌀', tier: 2, item: 'voidcrystal', itemName: '虚空结晶', starRes: { key: 'voidcrystal', n: 60 }, desc: '大量虚空结晶' },
  { id: 'sr_credits', name: '信用点券',   icon: '💳', tier: 1, item: 'credits', itemName: '信用点', credits: 120, desc: '战争线信用点' },
]);

export const STAR_RESOURCE_CARD_BY_ID = Object.fromEntries(STAR_RESOURCE_CARDS.map(c => [c.id, c]));

// 线程成长与消耗口径（单一真源，抽卡/班组/帧系统共用）
export const STAR_THREAD_MAX_LV = 10;
export function starThreadUpgradeCost(lv) {
  // v5.5（用户 12-16）：星际线程升级大幅涨价（基础 3 倍、成长 1.5→1.75）。
  return Math.round(300 * Math.pow(1.75, Math.max(0, (Number(lv) || 1) - 1)));
}
export function starThreadOutput(def, t) {
  const lv = Math.max(1, (t && t.lv) || 1);
  const dupe = Math.max(0, Math.min(6, (t && t.dupe) || 0));
  return (def.output || 0) * (1 + 0.08 * (lv - 1)) * (1 + 0.05 * dupe);
}
export function starThreadDrain(def, t) {
  const lv = Math.max(1, (t && t.lv) || 1);
  return (def.cps || 0) * (1 + 0.1 * (lv - 1));
}
