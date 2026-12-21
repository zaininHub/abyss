// v5.x 异形：随组织解锁显形的常驻异兽模块（数据层，纯函数零副作用）。
// 规格（用户拍板）：
//   1. 随组织解锁自动显形：不再消耗 FP 购买/精进/维持；组织发源建成并派驻线程即可生效；
//   2. 每组织一体异形，保留六体与主题；不再单独升级，也不再跟随最高异兽等级；
//   3. 维持与异兽同源：与异兽共享口粮（S.petFood），按异兽果腹逻辑进食/消耗，
//      断粮果腹归零 → 休眠（效果暂停，补粮后自动恢复，不死亡）；
//   4. 效果为固定加成（不显示成长规则），不再改写线程心境（wages 心境游走恢复基础规则）。
import { BUILDINGS } from './faithBuildings.js';
import { HUNGER_MAX } from './pets.js';

// 心境阶梯仍由异兽/线程模块与基础工资心境游走使用。
export const MOOD_POOL = Object.freeze(['超频', '优化', '高效', '正常']);
export const MOOD_RANK = Object.freeze({ '死锁': 0, '阻塞': 1, '正常': 2, '高效': 3, '优化': 4, '超频': 5 });

// 六体异形各自对应一条固定效果。
export const SHAPE_BONUS = Object.freeze({
  xuanmen: Object.freeze({ key: 'global', value: 0.025, label: '全局产出' }),
  riyue: Object.freeze({ key: 'rp', value: 0.05, label: 'RP 产出' }),
  tianqi: Object.freeze({ key: 'cap', value: 0.025, label: '资源上限' }),
  yueying: Object.freeze({ key: 'faith', value: 0.05, label: '信仰产出' }),
  shangjin: Object.freeze({ key: 'dm', value: 0.05, label: 'DM 产出' }),
  guxing: Object.freeze({ key: 'offline', value: 0.10, label: '离线收益' }),
});

// 六体异形注册表（每组织一体）。主题保留，效果统一走 SHAPE_BONUS。
export const SHAPES = Object.freeze([
  { org: 'xuanmen', line: 'zhongtu', icon: '🍃', name: '拂泽', bonus: SHAPE_BONUS.xuanmen },
  { org: 'riyue', line: 'zhongtu', icon: '⏳', name: '晷轮', bonus: SHAPE_BONUS.riyue },
  { org: 'tianqi', line: 'oulu', icon: '🛡️', name: '圣库', bonus: SHAPE_BONUS.tianqi },
  { org: 'yueying', line: 'oulu', icon: '🗡️', name: '信条', bonus: SHAPE_BONUS.yueying },
  { org: 'shangjin', line: 'west', icon: '🎯', name: '猎手之眼', bonus: SHAPE_BONUS.shangjin },
  { org: 'guxing', line: 'west', icon: '⭐', name: '约印', bonus: SHAPE_BONUS.guxing },
]);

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

// 模块解锁谓词：任一异形所在战线已归槽组织或已满足自动显形条件。
export function shapesUnlocked(st) {
  const chron = st && st.religion && st.religion.chron;
  if (!chron || !chron.lines) return false;
  return SHAPES.some(def => {
    const line = chron.lines[def.line];
    return !!(line && line.org === def.org) || shapeGateOpen(st, def);
  });
}

// 异形是否处于生效状态：已解锁且未休眠（无记录视为初始满果腹状态）。
export function shapeActive(st, def) {
  if (!shapeGateOpen(st, def)) return false;
  const rec = st && st.religion && st.religion.shapes && st.religion.shapes[def.org];
  return !(rec && rec.dormant);
}

// 读取指定效果乘区（多个同键异形相乘；当前每键唯一）。
function shapeMult(st, key) {
  let m = 1;
  for (const def of SHAPES) {
    if (def.bonus.key !== key || !shapeActive(st, def)) continue;
    m *= 1 + def.bonus.value;
  }
  return m;
}

export function shapeGlobalMult(st) { return shapeMult(st, 'global'); }
export function shapeRpMult(st) { return shapeMult(st, 'rp'); }
export function shapeCapMult(st) { return shapeMult(st, 'cap'); }
export function shapeFaithMult(st) { return shapeMult(st, 'faith'); }
export function shapeDmMult(st) { return shapeMult(st, 'dm'); }
export function shapeOfflineMult(st) { return shapeMult(st, 'offline'); }

// 异形卡面展示用：固定加成百分比文本。
export function shapeBonusPct(def) {
  return def.bonus.value * 100;
}
