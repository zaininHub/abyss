// v5.0 战争线（星球大战）：阵营 / 星区 / 舰船 / 英雄 / 帝国反攻 / 死星。
// 只影响星际内部（信用点、凯伯、星区收益、舰队与死星），不产出大世界资源。

export const FACTIONS = Object.freeze({
  rebel:   { id: 'rebel',   name: '义军同盟',     icon: '🔵', color: '#4a9eff', desc: '以弱胜强：舰队维修更便宜，反攻防御更强' },
  empire:  { id: 'empire',  name: '银河帝国',     icon: '🔴', color: '#f85149', desc: '秩序与火力：造舰更快，星区收益更高' },
  neutral: { id: 'neutral', name: '中立走私者',   icon: '🟡', color: '#c8a24a', desc: '两边做生意：信用点收益更高，阵营任务更灵活' },
});
export const FACTION_IDS = Object.keys(FACTIONS);
export const FACTION_SWITCH_COST = Object.freeze({ credits: 8000, cps: 500 });

// v5.5（第 25 轮）：兵员来自星际线程；进攻占用空闲线程并按天数推进。
//   attackDays = 进攻该星区所需天数（进度条按在线游戏天推进，结束后释放线程）。
export const SECTORS = Object.freeze([
  { id: 'local',     name: '本地泡',   galaxy: 'moon',      garrison: 10,   attackDays: 1, income: 0.05, desc: '母港：攻占后 +1 舰队容量' },
  { id: 'mars',      name: '火星',     galaxy: 'mars',      garrison: 30,   attackDays: 2, income: 0.2,  desc: '第一场阵营任务的舞台' },
  { id: 'jupiter',   name: '木星',     galaxy: 'jupiter',   garrison: 80,   attackDays: 3, income: 0.8,  desc: '船坞折扣：造舰更便宜' },
  { id: 'centauri',  name: '半人马',   galaxy: 'centauri',  garrison: 200,  attackDays: 4, income: 2.0,  desc: '贸易航线：信用点收益更高' },
  { id: 'edge',      name: '银河边缘', galaxy: 'edge',      garrison: 600,  attackDays: 5, income: 5.0,  desc: '死星工地' },
  { id: 'andromeda', name: '仙女座',   galaxy: 'andromeda', garrison: 1200, attackDays: 6, income: 12.0, desc: '终局星区' },
]);
export const SECTOR_BY_ID = Object.fromEntries(SECTORS.map(s => [s.id, s]));
export const SECTOR_IDS = SECTORS.map(s => s.id);

// v5.5：船坞与英雄随已控制星区数逐步解锁（unlockSectors = 需要控制的外星星区数量，不含母港）。
export const SHIPS = Object.freeze({
  scout:    { id: 'scout',    name: '侦察艇', icon: '🛸', credits: 160,   cps: 20,   durDays: 0.5, power: 10,  unlockSectors: 0 },
  corvette: { id: 'corvette', name: '护卫舰', icon: '🚤', credits: 400,   cps: 50,   durDays: 1,   power: 30,  unlockSectors: 1 },
  transport:{ id: 'transport',name: '运输舰', icon: '📦', credits: 800,   cps: 80,   durDays: 1.5, power: 10,  unlockSectors: 2 },
  assault:  { id: 'assault',  name: '突击舰', icon: '🚀', credits: 1200,  cps: 120,  durDays: 2,   power: 90,  unlockSectors: 3 },
  flagship: { id: 'flagship', name: '旗舰',   icon: '🛳️', credits: 4000,  cps: 400,  durDays: 4,   power: 300, unlockSectors: 4 },
  destroyer:{ id: 'destroyer',name: '歼星舰', icon: '🌑', credits: 10000, cps: 1000, durDays: 6,   power: 800, unlockSectors: 5 },
});
export const SHIP_IDS = Object.keys(SHIPS);

export const HEROES = Object.freeze({
  pilot:     { id: 'pilot',     name: '飞行员', icon: '🧑‍✈️', kyber: 3, power: 0.10,      desc: '舰队战力 +10%',    unlockSectors: 0 },
  commander: { id: 'commander', name: '指挥官', icon: '🎖️', kyber: 5, power: 0.20,      desc: '舰队战力 +20%',    unlockSectors: 1 },
  engineer:  { id: 'engineer',  name: '工程师', icon: '🔧', kyber: 5, deathstar: 0.15,  desc: '死星攻坚伤害 +15%', unlockSectors: 2 },
  smuggler:  { id: 'smuggler',  name: '走私者', icon: '💰', kyber: 4, income: 0.15,     desc: '星区收益 +15%',    unlockSectors: 3 },
});
export const HERO_IDS = Object.keys(HEROES);

export const WAR = Object.freeze({
  unlockExpeditions: 12,
  unlockChapter: 5,
  raidIntervalDays: 8,
  raidMinChapter: 7,
  raidTroopLoss: 0.3, // 敌方卷土重来失守时损失的我方兵员比例
  raidResponseDays: 3, // 敌方卷土重来任务留给玩家主动迎战的天数，逾期默认失守
  raidCountdownDays: 3, // 距离下次反攻只剩这么多天时，才在界面显示倒计时
  raidHintLeadDays: 5, // 提前通过日志给出隐晦预警的天数
  raidWoundedShare: 0.5, // 失守兵员中转为伤兵的比例
  deathStarRevealExpeditions: 24,
  deathStarRevealChapter: 8,
  deathStarGoal: 100,
  deathStarPerDay: 2,
  assaultChapter: 9,
  assaultSectors: 4,
  assaultFleetPower: 1500,
  assaultLossOnFail: 0.3,
  assaultProgressOnFail: 20,
  troopPower: 1, // 每名兵员（驻军）提供 1 点战力，与舰队一同进攻/防御
  troopLevyPerThreadDay: 2, // 每名已拥有的星际线程每日产出 2 兵员
  troopCapBase: 50, // 兵营 Lv.0 的兵员上限
  troopCapPerLv: 75, // 每级兵营增加的兵员上限
  troopEnergyCost: 1, // 每名新兵员消耗 1 能量
  barrackMaxLv: 10, // 兵营等级上限
  barrackBaseCredits: 120, // 1 级兵营信用点成本
  barrackBaseCps: 30, // 1 级兵营 CPS 成本
  barrackCostGrowth: 1.5, // 每级成本倍率
  barrackPowerPerLv: 0.10, // 每级兵员战力 +10%
  barrackLevyPerLv: 0.15, // 每级线程产兵 +15%
  barrackCapacityEvery: 2, // 每 2 级船坞容量 +1
  woundedHealEnergy: 1, // 每名伤兵治疗消耗的能量
  energyRefillCredits: 30, // 修复补能一次消耗的信用点
  energyRefillGain: 10, // 修复补能一次恢复的能量
  drillMaxLv: 10, // 转化训练等级上限
  drillBaseCredits: 300, // 转化训练 1 级信用点成本
  drillBaseCps: 80, // 转化训练 1 级 CPS 成本
  drillCostGrowth: 1.6, // 转化训练每级成本倍率
  drillLevyPerLv: 0.10, // 转化训练每级线程产兵 +10%
  assaultReward: { credits: 5000, starCore: 20, kyber: 10, income: 0.10 },
});

// 基础星际任务（常驻 3 槽）：即使不打仗，也有稳定星核来源。
export const STAR_TASKS = Object.freeze({
  // v5.0 反馈⑤：任务与探索拆开产出——探索负责 CPS/ES，任务负责星核 + 专属星资。
  // v5.0 反馈②（本轮）：任务完成后绑定线程需休息 game days，休息期间不可再派遣。
  scout:     { id: 'scout',     name: '侦察', icon: '🔭', durDays: 0.5, threads: 1, cps: 20,  restDays: 0.5, reward: { starCore: 4,  starRes: { key: 'stardust', n: 20 } } },
  cruise:    { id: 'cruise',    name: '巡航', icon: '🛰', durDays: 1.5, threads: 1, cps: 60,  restDays: 1,   reward: { starCore: 8,  starRes: { key: 'voidcrystal', n: 12 } } },
  transport: { id: 'transport', name: '运输', icon: '📦', durDays: 3,   threads: 2, cps: 150, restDays: 2,   reward: { starCore: 14, starRes: { key: 'voidcrystal', n: 6 } } },
});
export const STAR_TASK_IDS = Object.keys(STAR_TASKS);

export const DEATH_STAR_PHASES = Object.freeze([
  { id: 1, name: '外围舰队', desc: '突破帝国封锁舰队', power: 1500 },
  { id: 2, name: '护盾发生器', desc: '工程师带 3 凯伯破坏护盾', power: 1800, kyber: 3 },
  { id: 3, name: '反应堆', desc: '命中死星核心', power: 2200 },
]);
