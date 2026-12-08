// v5.0 战争线（星球大战）：阵营 / 星区 / 舰船 / 英雄 / 帝国反攻 / 死星。
// 只影响星际内部（信用点、凯伯、星区收益、舰队与死星），不产出大世界资源。

export const FACTIONS = Object.freeze({
  rebel:   { id: 'rebel',   name: '义军同盟',     icon: '🔵', color: '#4a9eff', desc: '以弱胜强：舰队维修更便宜，反攻防御更强' },
  empire:  { id: 'empire',  name: '银河帝国',     icon: '🔴', color: '#f85149', desc: '秩序与火力：造舰更快，星区收益更高' },
  neutral: { id: 'neutral', name: '中立走私者',   icon: '🟡', color: '#c8a24a', desc: '两边做生意：信用点收益更高，阵营任务更灵活' },
});
export const FACTION_IDS = Object.keys(FACTIONS);
export const FACTION_SWITCH_COST = Object.freeze({ credits: 8000, cps: 500 });

export const SECTORS = Object.freeze([
  { id: 'local',     name: '本地泡',   galaxy: 'moon',      garrison: 0,    income: 0.05, desc: '母港：开局即控制，+1 舰队容量' },
  { id: 'mars',      name: '火星',     galaxy: 'mars',      garrison: 30,   income: 0.2,  desc: '第一场阵营任务的舞台' },
  { id: 'jupiter',   name: '木星',     galaxy: 'jupiter',   garrison: 80,   income: 0.8,  desc: '船坞折扣：造舰更便宜' },
  { id: 'centauri',  name: '半人马',   galaxy: 'centauri',  garrison: 200,  income: 2.0,  desc: '贸易航线：信用点收益更高' },
  { id: 'edge',      name: '银河边缘', galaxy: 'edge',      garrison: 600,  income: 5.0,  desc: '死星工地' },
  { id: 'andromeda', name: '仙女座',   galaxy: 'andromeda', garrison: 1200, income: 12.0, desc: '终局星区' },
]);
export const SECTOR_BY_ID = Object.fromEntries(SECTORS.map(s => [s.id, s]));
export const SECTOR_IDS = SECTORS.map(s => s.id);

export const SHIPS = Object.freeze({
  scout:    { id: 'scout',    name: '侦察艇', icon: '🛸', credits: 80,   cps: 10,  durDays: 0.5, power: 10 },
  corvette: { id: 'corvette', name: '护卫舰', icon: '🚤', credits: 200,  cps: 25,  durDays: 1,   power: 30 },
  assault:  { id: 'assault',  name: '突击舰', icon: '🚀', credits: 600,  cps: 60,  durDays: 2,   power: 90 },
  transport:{ id: 'transport',name: '运输舰', icon: '📦', credits: 400,  cps: 40,  durDays: 1.5, power: 10 },
  flagship: { id: 'flagship', name: '旗舰',   icon: '🛳️', credits: 2000, cps: 200, durDays: 4,   power: 300 },
  destroyer:{ id: 'destroyer',name: '歼星舰', icon: '🌑', credits: 5000, cps: 500, durDays: 6,   power: 800 },
});
export const SHIP_IDS = Object.keys(SHIPS);

export const HEROES = Object.freeze({
  pilot:     { id: 'pilot',     name: '飞行员', icon: '🧑‍✈️', kyber: 3, power: 0.10, desc: '舰队战力 +10%' },
  commander: { id: 'commander', name: '指挥官', icon: '🎖️', kyber: 5, power: 0.20, desc: '舰队战力 +20%' },
  engineer:  { id: 'engineer',  name: '工程师', icon: '🔧', kyber: 5, deathstar: 0.15, desc: '死星攻坚伤害 +15%' },
  smuggler:  { id: 'smuggler',  name: '走私者', icon: '💰', kyber: 4, income: 0.15, desc: '星区收益 +15%' },
});
export const HERO_IDS = Object.keys(HEROES);

export const WAR = Object.freeze({
  unlockExpeditions: 12,
  unlockChapter: 5,
  raidIntervalDays: 8,
  raidMinChapter: 7,
  deathStarRevealExpeditions: 24,
  deathStarRevealChapter: 8,
  deathStarGoal: 100,
  deathStarPerDay: 2,
  assaultChapter: 9,
  assaultSectors: 4,
  assaultFleetPower: 1500,
  assaultLossOnFail: 0.3,
  assaultProgressOnFail: 20,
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
