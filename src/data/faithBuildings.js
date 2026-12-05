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
  randomShare: 0.3,      // 对决随机项权重（胜负 = 对抗值 + rand×对抗值×randomShare，必含随机，拍板12/19）
  winEpMult: 0.20,       // 胜方：该线拍点 EP +20% 永久（线内）
  loserKick: [1, 2],     // 败方随机逐出 1~2 线程（进冷静期）
  chipPerFeed: 40,       // 筹码投喂单价（FP → 对抗值）
  decayPerDay: 0.01,     // 差值自然衰减 1%/游戏天（无终局、此消彼长可逆）
  coolDays: 10           // 对决后同线冷却（游戏天）——v4.6.28 review 组合拳③：期间 diff 只衰减不累计
});
