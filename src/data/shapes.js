// v4.1.0 异形：根据宗教线组织解锁的常驻异兽模块（数据层，纯函数零副作用）。
// 规格（用户拍板）：
//   1. 首次解锁组织后解锁该模块（模块解锁谓词 = 任一斋志战线已归槽组织）；
//   2. 模块内容根据组织来定——每组织一体异形，机制互不重叠；
//   3. 必须完成本组织所在战线的「斋志 · 残页链」补全（chainComplete）才可购买，
//      未解锁前名称显示「??？」、图标正常显示；
//   4. 购买消耗 FP，效果是影响线程心境（wages 心境游走），常驻（在册即生效、不可出战），
//      存活维持与升级均消耗 FP；断供 → 休眠（效果暂停，FP 恢复自动显形，不死亡）。
// 经济：购买 1500 FP；升级 600×2^(lv-1)，上限 5 级；存活维持 0.02×lv FP/s。
// 组织改名（12-03 用户修正）：欧陆线 = 圣殿骑士（原天启密会）/ 刺客（原月影修道会），
//   内部 id（tianqi/yueying）不变以保旧档；西线补齐两组织（3 线 × 每线 2 组织），
//   西线组织暂无分支迁移映射（LEGACY_BRANCH_MAP 待西线分支落地时扩展）。

import { BUILDINGS } from './faithBuildings.js';

export const SHAPE_BUY_COST = 1500;   // 显形（购买）FP
export const SHAPE_UPG_BASE = 600;    // 精进（升级）基础 FP，600×2^(lv-1)
export const SHAPE_MAX_LV = 5;        // 精进上限
export const SHAPE_UPKEEP_BASE = 0.02; // 存活维持 FP/s 基数，×lv

// 心境阶梯（wages 心境游走的池/比较真源；与 src/data/threads.js MOOD_MULT 对应）。
export const MOOD_POOL = Object.freeze(['超频', '优化', '高效', '正常']);
export const MOOD_RANK = Object.freeze({ '死锁': 0, '阻塞': 1, '正常': 2, '高效': 3, '优化': 4, '超频': 5 });

// 六体异形注册表（每组织一体；kind 决定 wages 心境游走的改写方式）。
//   drift   拂泽（玄门 · 顺应天时）：心境游走更快——重掷概率 0.1×(1+0.5×lv)
//   ratchet 晷轮（永生日轮 · 免除重复）：心境只向更高处重掷，不再回落
//   memory  圣库（圣殿骑士 · 替人保管遗忘）：记住线程达到过的「超频」，欠薪跌落后复薪自动归还
//   sync    信条（刺客 · 分散守约）：全员同拍——掷一次判定，全队非「超频」线程共变同一心境；
//           概率 0.1+0.04×lv
//   hunt    猎手之眼（灰谷赏金行会 · 追讨旧债）：专猎低迷——「正常/死锁」线程重掷概率
//           min(0.6, 0.1+0.1×lv)，其余照常
//   floor   约印（孤星圣约堂 · 替人保管誓言）：守约托底——全员心境不低于「高效」，
//           游走池亦只含「高效/超频」
export const SHAPES = Object.freeze([
  { org: 'xuanmen', line: 'zhongtu', icon: '🍃', name: '拂泽', kind: 'drift',
    story: '顺应天时：山雾昼夜轮转不止，线程心境也随之加快流转。' },
  { org: 'riyue', line: 'zhongtu', icon: '⏳', name: '晷轮', kind: 'ratchet',
    story: '免除重复：日轮不落第二次，心境一旦攀高便不再回落。' },
  { org: 'tianqi', line: 'oulu', icon: '🛡️', name: '圣库', kind: 'memory',
    story: '替人保管遗忘：圣殿封存每个线程抵达过的「超频」，欠薪跌落后复薪即归还。' },
  { org: 'yueying', line: 'oulu', icon: '🗡️', name: '信条', kind: 'sync',
    story: '分散守约：兄弟会同拍而动——一次判定，全员共担同一心境。' },
  { org: 'shangjin', line: 'west', icon: '🎯', name: '猎手之眼', kind: 'hunt',
    story: '追讨旧债：猎手只盯低迷的猎物——心境跌至谷底的线程会被更快地「讨回来」。' },
  { org: 'guxing', line: 'west', icon: '⭐', name: '约印', kind: 'floor',
    story: '替人保管誓言：约印烙在每个人身上——心境不许低于「高效」，这是堂里的底线。' },
]);

export function shapeUpgradeCost(lv) {
  return Math.round(SHAPE_UPG_BASE * Math.pow(2, Math.max(0, (lv || 1) - 1)));
}

export function shapeUpkeepPerSec(lv) {
  return SHAPE_UPKEEP_BASE * (lv || 1);
}

// 组织任务口径（用户拍板）：本组织所在战线的斋志残页链补全（按该线残页总数）。
// 注意：FAITH_LINES 是数组（条目 {id, relics[], …}），按 id 查找，不能下标直取。
export function shapeGateOpen(st, def) {
  // v4.4.0 P3：组织解锁=发源地建成（§3「建造即解锁组织」——line.org 只是战线初始阵营叙事）。
  const rec = st && st.religion && st.religion.buildings;
  const line = st && st.religion && st.religion.chron && st.religion.chron.lines && st.religion.chron.lines[def.line];
  if (line && line.splitOrg && line.splitOrg !== def.org) return false; // v4.8.7：分宗后另一路线封存
  const bDef = BUILDINGS && BUILDINGS.find ? BUILDINGS.find(b => b.org === def.org) : null;
  const built = !!(bDef && rec && rec[bDef.id] && rec[bDef.id].lv >= 1);
  if (!built) return false;
  // 拍板⑤：异形解锁还要求对应组织有驻扎线程。
  return (st.cultists || []).some(c => c.org === def.org);
}

// 模块解锁谓词：任一异形所在战线已归槽组织（规格 1「首次解锁组织后解锁该模块」）。
export function shapesUnlocked(st) {
  const chron = st && st.religion && st.religion.chron;
  if (!chron || !chron.lines) return false;
  return SHAPES.some(def => {
    const line = chron.lines[def.line];
    return !!(line && line.org === def.org);
  });
}

// 当前显形异形（每名信众同一时间至多一体生效；多体在册时取注册序第一体非休眠者）。
export function activeShape(st) {
  const recs = st && st.religion && st.religion.shapes;
  if (!recs) return null;
  for (const def of SHAPES) {
    const rec = recs[def.org];
    if (rec && !rec.dormant) return { def, rec };
  }
  return null;
}

// wages 心境游走参数包（纯数据，wages.js 不读宗教状态机，避免跨环依赖）。
// kind='none' 时 chance/pool 与基础行为完全一致（0.1 / 四池）。
export function shapeMoodPlan(st) {
  const a = activeShape(st);
  if (!a) return { kind: 'none', chance: 0.1, pool: MOOD_POOL };
  const lv = a.rec.lv || 1;
  const plan = { kind: a.def.kind, lv, chance: 0.1, pool: MOOD_POOL };
  if (a.def.kind === 'drift') plan.chance = 0.1 * (1 + 0.5 * lv);
  else if (a.def.kind === 'ratchet') plan.ratchet = true;
  else if (a.def.kind === 'memory') plan.memoryBest = true;
  else if (a.def.kind === 'sync') plan.chance = 0.1 + 0.04 * lv;
  else if (a.def.kind === 'hunt') plan.huntLow = Math.min(0.6, 0.1 + 0.1 * lv);
  else if (a.def.kind === 'floor') { plan.floor = true; plan.floorPool = ['超频', '高效']; }
  return plan;
}
