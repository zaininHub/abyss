// v4.8.14：相对论论文链（星图 · 爱因斯坦奇迹年 → 广义相对论）
// 设计：6 篇论文按顺序学习，前一篇完成后才显示下一篇；研读到 3/6 即「掌握跃迁」。
// v4.8.15：论文改为消耗「星际燃料 CPS」+ 累计远征次数门槛——理论必须通过实际飞行验证，
//   不再消耗 RP。研读到 3/6 后开放跃迁；后三篇继续提供跃迁相关加成。
// 旧档兼容：已拥有「跃迁理论」等级或用过跃迁的玩家自动视为已掌握（不回收能力），
//   论文仍可继续研读以获得加成。
// 本文件保持纯数据/纯函数，不依赖 state 单例，供 expedition 与 shop 共用，避免循环依赖。
export const RELATIVITY_WARP_REQUIRED = 3;

// v5.1.0-alpha 反馈：研读不再即时完成——付 CPS 起研，再按「在线游戏天」推进（暂停/离线冻结）。
//   days 为该篇的研究工期（游戏天，1 天 = 600 在线秒）；六篇合计 12 游戏天。
export const RELATIVITY_PAPERS = Object.freeze([
  {
    id: 'rel_light', year: 1905, title: '论光的产生与转化',
    cost: 100, flights: 2, jump: 0.03, days: 1,
    desc: '光量子假说：跃迁观测精度提升，航行时间 -3%',
  },
  {
    id: 'rel_brownian', year: 1905, title: '热的分子运动论所要求的静止液体中悬浮小粒子的运动',
    cost: 200, flights: 4, jump: 0.03, days: 1,
    desc: '布朗运动：航行扰动抑制，航行时间 -3%',
  },
  {
    id: 'rel_sr', year: 1905, title: '论动体的电动力学',
    cost: 400, flights: 6, jump: 0.06, mastery: true, days: 2,
    desc: '狭义相对论：洛伦兹变换，航行时间 -6%；掌握跃迁，解锁「跃迁加速」',
  },
  {
    id: 'rel_emc2', year: 1905, title: '物体的惯性同它所含的能量有关吗？',
    cost: 800, flights: 9, warpCost: 0.10, days: 2,
    desc: '质能等价 E=mc²：跃迁燃料消耗 -10%',
  },
  {
    id: 'rel_gr', year: 1915, title: '广义相对论的基础',
    cost: 1600, flights: 13, jump: 0.08, days: 3,
    desc: '等效原理与时空弯曲：航行时间 -8%',
  },
  {
    id: 'rel_field', year: 1915, title: '引力场方程',
    cost: 3200, flights: 18, jump: 0.10, days: 3,
    desc: '引力场方程：航行时间 -10%',
  },
]);

function relPapers(s) {
  return (s && s.starchart && s.starchart.papers) || {};
}
export function relPaperLearned(s, id) {
  return (relPapers(s)[id] || 0) >= 1;
}
export function relativityLearnedCount(s) {
  return RELATIVITY_PAPERS.reduce((n, p) => n + (relPaperLearned(s, p.id) ? 1 : 0), 0);
}
export function nextRelativityPaper(s) {
  return RELATIVITY_PAPERS.find(p => !relPaperLearned(s, p.id)) || null;
}
// 旧档：买过「跃迁理论」或用过跃迁 → 视为已掌握（论文仍可继续研读拿加成）
export function relativityLegacy(s) {
  return ((s && s.rpTheories && s.rpTheories.rp_jump) || 0) > 0 || ((s && s.jumpUses) || 0) > 0;
}
export function warpMastered(s) {
  return relativityLegacy(s) || relativityLearnedCount(s) >= RELATIVITY_WARP_REQUIRED;
}
// 手动「跃迁加速」需要 6/6 全部研读完成；旧档的跃迁掌握仍继承。
export function relativityComplete(s) {
  return relativityLegacy(s) || relativityLearnedCount(s) >= RELATIVITY_PAPERS.length;
}
// 论文提供的航行时间缩短（加法叠加，只算真正学过的论文）
export function relativityJumpBonus(s) {
  return RELATIVITY_PAPERS.reduce((sum, p) => sum + (relPaperLearned(s, p.id) ? (p.jump || 0) : 0), 0);
}
// 论文提供的跃迁燃料折扣（乘法叠加）
export function relativityWarpCostMult(s) {
  return RELATIVITY_PAPERS.reduce((mult, p) => (relPaperLearned(s, p.id) ? mult * (1 - (p.warpCost || 0)) : mult), 1);
}
