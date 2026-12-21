// 宗教建筑（发源地）—— v4.4.0 P3（设计稿 §3）
// 每线 2 座建筑 = 两组织的发源地；建造即解锁对应组织（line.org 仍由战线确立，建筑决定可驻扎名单）。
// 线内效果（设计稿拍板①）：不进全局乘区，只产出团结度/对抗筹码作用于本线组织与对决。
// 开工-完工制（设计稿 §12.1 防线1）：建造/升级 = 开工即付 FP → N 游戏天完工（离线不推进，挂编年史在线节拍钟）。

export const BUILD_DAYS_BY_LINE = Object.freeze({ zhongtu: 3, oulu: 5, west: 8 });

// orgEfficiency / chipsGain 的等级加成（组织升级，§5.1）与此处属性点共同决定线内强度。
export const BUILDINGS = Object.freeze([
  {
    id: 'xuelang', line: 'zhongtu', org: 'xuanmen', name: '听雪廊', icon: '🏮',
    base: 2000, growth: 1.75, maxLv: 10, trait: 'unity', unityPerLv: 2, chipsPerLv: 1,
    desc: '檐下雪落无声，玄门众灯夜谈——团结为纲。'
  },
  {
    id: 'rigui', line: 'zhongtu', org: 'riyue', name: '日晷台', icon: '📻',
    base: 6000, growth: 1.75, maxLv: 10, trait: 'siege', unityPerLv: 1, chipsPerLv: 2,
    desc: '晷影随日转，永生日轮数着每一次正午——对抗为纲。'
  },
  {
    id: 'antang', line: 'oulu', org: 'yueying', name: '集市暗堂', icon: '🎭',
    base: 40000, growth: 1.75, maxLv: 10, trait: 'unity', unityPerLv: 3, chipsPerLv: 1,
    desc: '集市深处有扇不挂牌的门——刺客信条的放散之所。'
  },
  {
    id: 'gongfang', line: 'oulu', org: 'tianqi', name: '圣器工坊', icon: '⚔️',
    base: 15000, growth: 1.75, maxLv: 10, trait: 'siege', unityPerLv: 1, chipsPerLv: 3,
    desc: '锤声昼夜不歇，圣殿骑士的甲胄在此淬火。'
  },
  {
    id: 'libaitang', line: 'west', org: 'guxing', name: '孤星礼拜堂', icon: '⛪',
    base: 260000, growth: 1.75, maxLv: 10, trait: 'unity', unityPerLv: 3, chipsPerLv: 1,
    desc: '荒原尽头的白尖顶——孤星圣约堂的钟声为赶路人而鸣。'
  },
  {
    id: 'yizhan', line: 'west', org: 'shangjin', name: '灰谷驿站', icon: '🐎',
    base: 100000, growth: 1.75, maxLv: 10, trait: 'siege', unityPerLv: 1, chipsPerLv: 3,
    desc: '换马不换人，灰谷赏金行会的告示板从不落灰。'
  }
]);

export function buildingCost(def, nextLv, costMultFn) {
  return Math.round(def.base * Math.pow(def.growth, nextLv - 1) * (costMultFn ? costMultFn() : 1));
}
export function buildingDays(line) {
  return BUILD_DAYS_BY_LINE[line] || 5;
}
export function buildingsByLine(lineId) {
  return BUILDINGS.filter(b => b.line === lineId);
}
export function lineByOrg(orgId) {
  const b = BUILDINGS.find(x => x.org === orgId);
  return b ? b.line : null;
}
export function orgsOfLine(lineId) {
  return BUILDINGS.filter(b => b.line === lineId).map(b => b.org);
}

// ── 组织升级（§5.1）：驻扎≥3/6/10 解锁；5/8/12 游戏天完工 ──
export const ORG_UPG = Object.freeze([
  { lv: 1, needDuty: 3, days: 5 },
  { lv: 2, needDuty: 6, days: 8 },
  { lv: 3, needDuty: 9, days: 12 }
]);
export const ORG_UPG_FP_EFF = 0.10;     // +10%/级 宗教线程 FP 效率
export const ORG_UPG_RELIC_DISCOUNT = 0.05; // -5%/级 寻访折扣，cap -15%
export const ORG_UPG_RELIC_DISCOUNT_CAP = 0.15;
export const ORG_UPG_CHIP_MULT = 0.25;  // +25%/级 筹码获取
export const ORG_UPG_SLOT = 3;          // 每级 +3 槽（3→6→9→12）；needDuty 3/6/9 ≤ 槽位，升级链无死锁
export const ORG_UPG_BASE_FP = 0;       // 升级免 FP（门槛=驻扎数，工期即成本）——定稿口径

// v4.6.66（用户 12-05 第 4 条）：团结度 → 宗室线程忠诚产出加成（每点 +1%，封顶见天赋/建筑等级上限）。
//   发源地建筑此前「团结/对抗」只在对决战力里生效，编年史前期零收益；现团结参与忠诚产出。
export const UNITY_LOYALTY_PER_POINT = 0.01;

// ── 对抗（§5.2）：ch6 起，线内差值累计 → 对决 ──
export const RIVALRY = Object.freeze({
  threshold: 300,        // 差值累计阈值（线内值）——v4.6.28 review：600 时自然首场要 17~50 真实小时，300 约 3~5h
  randomShare: 0.3,      // 【退役】旧版瞬时对决随机项权重（保留兼容；现由拔河条逐日推进）
  duelDays: 3,           // 对决持续 3 游戏天，拔河条逐日推进、到点按条位置结算
  duelJitter: 0.08,      // 开赛时拔河位置的小幅随机初偏（避免旗鼓相当时完全没有悬念）
  loserKick: [1, 2],     // 【退役】旧版败方逐出线程数（保留兼容；对决已改为不逐出线程）
  chipPerFeed: 40,       // 筹码投喂单价（每次投喂消耗的忠诚度）
  loyaltyPerChip: 4,     // 供奉换算：每 4 点忠诚度 = 1 × chipMult 对抗值（避免忠诚过度膨胀筹码）
  decayPerDay: 0.01,     // 差值自然衰减 1%/游戏天（无终局、此消彼长可逆）
  coolDays: 15,          // 对决后同线冷却（游戏天）——期间 diff 只衰减不累计；最近战果保留到冷静期结束
  duelChipRate: 0.25,    // 对决胜负资源变动：胜方 +25% 对抗值（至少 +30），败方 -25%（最多扣到 0）
  duelChipFloor: 30,     // 对决资源变动保底值，避免 0 筹码时战果文案显示 +0
});

// ===== 共同香火：每线 3 座通用建筑（分宗前共用；分宗后吃路线祝祷） =====
// v4.8.7（用户 12-07）：中土/欧陆/西部的通用建筑各自命名、效果分工——
//   fp（香火，直接加 FP/s）、relic（残页，降低寻访成本）、loyal（宗室，提升忠诚产出）。
//   分宗前三座中立共用；分宗后按所选组织路线给 20% 祝祷（团结：fp/loyal；对抗：relic/loyal）。
export const CORE_BUILDINGS = Object.freeze([
  // 中土
  { id: 'zt_xiangtang', line: 'zhongtu', slot: 'fp', name: '山门香堂', icon: '🕯️', base: 800, growth: 1.45, maxLv: 5,
    desc: '山门前的长明灯，替过路的线程留一口热香火。', fx: 'FP 产出 +0.01/s/级' },
  { id: 'zt_cangjing', line: 'zhongtu', slot: 'relic', name: '藏经阁', icon: '📜', base: 1200, growth: 1.45, maxLv: 5,
    desc: '残页在此归档，寻访的线程少走一段弯路。', fx: '残页寻访成本 -4%/级' },
  { id: 'zt_zhaitang', line: 'zhongtu', slot: 'loyal', name: '斋堂', icon: '🍚', base: 1600, growth: 1.45, maxLv: 5,
    desc: '一碗斋饭，换来宗室多守一夜。', fx: '宗室忠诚产出 +5%/级' },
  // 欧陆
  { id: 'ou_xiudaoyuan', line: 'oulu', slot: 'fp', name: '修道院', icon: '⛪', base: 6000, growth: 1.45, maxLv: 5,
    desc: '钟声一响，旧大陆的线程便知道该往哪走。', fx: 'FP 产出 +0.01/s/级' },
  { id: 'ou_shanxieshi', line: 'oulu', slot: 'relic', name: '缮写室', icon: '✒️', base: 9000, growth: 1.45, maxLv: 5,
    desc: '灯下誊抄的不只是经文，还有被涂改的旧航线。', fx: '残页寻访成本 -4%/级' },
  { id: 'ou_shengtan', line: 'oulu', slot: 'loyal', name: '圣坛', icon: '🕯️', base: 12000, growth: 1.45, maxLv: 5,
    desc: '圣坛前的誓词很短，守誓的线程却很长。', fx: '宗室忠诚产出 +5%/级' },
  // 西部
  { id: 'we_yingshe', line: 'west', slot: 'fp', name: '篝火营地', icon: '🔥', base: 40000, growth: 1.45, maxLv: 5,
    desc: '荒原上的火不熄，赶路的线程就有歇脚处。', fx: 'FP 产出 +0.01/s/级' },
  { id: 'we_tuteng', line: 'west', slot: 'relic', name: '图腾柱', icon: '🪶', base: 60000, growth: 1.45, maxLv: 5,
    desc: '柱上的刻痕是路标，也是给后来者留的暗号。', fx: '残页寻访成本 -4%/级' },
  { id: 'we_jisuo', line: 'west', slot: 'loyal', name: '祭所', icon: '🪘', base: 80000, growth: 1.45, maxLv: 5,
    desc: '鼓点落下时，宗室的誓言比枪声更远。', fx: '宗室忠诚产出 +5%/级' },
]);
export const CORE_BUILD_DAYS = Object.freeze([1, 1, 2, 2, 3]); // 首级 1 天，每 2 级 +1 天
export const CORE_UNLOCK_LV = 2; // 下一座通用建筑需前一座达到 2 级
export const SPLIT_CHAPTER = Object.freeze({ zhongtu: 5, oulu: 9, west: 12 });
export const CORE_BLESSING = 0.20; // 分宗后路线祝祷 +20%

export function splitChapterOf(lineId) { return SPLIT_CHAPTER[lineId] || 0; }
export function coreBuildingsByLine(lineId) { return CORE_BUILDINGS.filter(b => b.line === lineId); }
// 循序渐进：同线按数据顺序，前一座达到 CORE_UNLOCK_LV 才解锁下一座
export function coreBuildingUnlocked(def, st) {
  const list = CORE_BUILDINGS.filter(b => b.line === def.line);
  const idx = list.findIndex(b => b.id === def.id);
  if (idx <= 0) return true;
  const prev = list[idx - 1];
  const rec = st && st.religion && st.religion.buildings && st.religion.buildings[prev.id];
  return ((rec && rec.lv) || 0) >= CORE_UNLOCK_LV;
}
export function coreBuildingCost(def, nextLv) { return Math.round(def.base * Math.pow(def.growth, nextLv - 1)); }
export function coreBuildingDays(def, nextLv) {
  const base = CORE_BUILD_DAYS[Math.min(Math.max(0, nextLv - 1), CORE_BUILD_DAYS.length - 1)];
  const mult = { zhongtu: 1, oulu: 1.25, west: 1.5 }[def.line] || 1;
  return Math.max(1, Math.round(base * mult));
}
export function chosenOrgOf(lineId, st) {
  const line = st && st.religion && st.religion.chron && st.religion.chron.lines && st.religion.chron.lines[lineId];
  return (line && line.splitOrg) || null;
}
// v5.2.21（用户 12-15 第 5 轮反馈）：路线祝祷效果口径——把「+20%」说清是哪些通用建筑、加成什么。
export const CORE_SLOT_NAMES = Object.freeze({ fp: '香火', relic: '残页', loyal: '宗室' });
export const ORG_TRAIT_NAMES = Object.freeze({ unity: '团结', siege: '对抗' });
const SLOT_BLESS_FX = Object.freeze({ fp: '香火产出', relic: '残页减免', loyal: '宗室产出' });
/** 路线祝祷作用于哪些通用建筑位（团结：香火/宗室；对抗：残页/宗室）。 */
export function traitBlessSlots(trait) {
  return trait === 'unity' ? ['fp', 'loyal'] : trait === 'siege' ? ['relic', 'loyal'] : [];
}
/** 路线祝祷可读效果：如「团结祝祷：香火产出、宗室产出 +20%」。 */
export function traitBlessLabel(trait) {
  const slots = traitBlessSlots(trait).map(s => SLOT_BLESS_FX[s]).join('、');
  const name = ORG_TRAIT_NAMES[trait] || trait;
  return `${name}祝祷：${slots} +${Math.round(CORE_BLESSING * 100)}%`;
}
export function coreTraitMult(lineId, slot, st) {
  const orgId = chosenOrgOf(lineId, st);
  if (!orgId) return 1;
  const b = BUILDINGS.find(x => x.org === orgId);
  if (!b) return 1;
  const bless = (b.trait === 'unity' && (slot === 'fp' || slot === 'loyal'))
    || (b.trait === 'siege' && (slot === 'relic' || slot === 'loyal'));
  return bless ? 1 + CORE_BLESSING : 1;
}
export function coreLevelOf(lineId, slot, st) {
  let lv = 0;
  const recs = (st && st.religion && st.religion.buildings) || {};
  for (const b of CORE_BUILDINGS) if (b.line === lineId && b.slot === slot) lv += (recs[b.id] && recs[b.id].lv) || 0;
  return lv;
}
export function coreFpPerSec(st) {
  let r = 0;
  const recs = (st && st.religion && st.religion.buildings) || {};
  for (const b of CORE_BUILDINGS) {
    if (b.slot !== 'fp') continue;
    const lv = (recs[b.id] && recs[b.id].lv) || 0;
    if (lv > 0) r += 0.01 * lv * coreTraitMult(b.line, 'fp', st);
  }
  return r;
}
export function coreRelicDiscount(lineId, st) {
  return Math.min(0.20, 0.04 * coreLevelOf(lineId, 'relic', st) * coreTraitMult(lineId, 'relic', st));
}
export function coreLoyalBonus(lineId, st) {
  return 0.05 * coreLevelOf(lineId, 'loyal', st) * coreTraitMult(lineId, 'loyal', st);
}
