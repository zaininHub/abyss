// v5.0 战争线：阵营 / 星区 / 舰队 / 帝国反攻 / 死星。
// 只使用星际内部货币（信用点 / 凯伯 / CPS），不产出任何大世界资源。
import { S, save } from '../state.js';
import { fmt } from './economy.js';
import { log, toast, dirty } from '../core/runtime.js';
import { chapterAtLeast } from '../core/chapterGates.js';
import { SEC_PER_DAY } from '../core/time.js';
import { galacticState, starState, expeditionsDone, starTasksUnlocked, addStarCore } from './starState.js';
import {
  FACTIONS, FACTION_SWITCH_COST, SECTORS, SECTOR_BY_ID, SECTOR_IDS, SHIPS, SHIP_IDS,
  HEROES, WAR, STAR_TASKS, DEATH_STAR_PHASES,
} from '../data/galacticWar.js';
import { starLineBonusOf, ownedStarThreads, starThreadResting } from './starThreads.js';
import { BALANCE } from '../data/balance.js';
import { researchMult } from '../core/research.js';
import { relativityComplete } from '../data/relativity.js';

export function warUnlocked() {
  return expeditionsDone() >= WAR.unlockExpeditions && chapterAtLeast(WAR.unlockChapter, S);
}

export function faction() { return galacticState().faction; }

function conqueredCount() {
  return controlledSectors().filter(s => s.id !== 'local').length;
}

/** 星区按顺序解锁：从本地泡开始，后续每个星区都需先控制前一个星区。 */
export function sectorUnlocked(id) {
  if (!warUnlocked()) return false;
  const idx = SECTOR_IDS.indexOf(id);
  if (idx < 0) return false;
  if (idx === 0) return true;
  if (sectorState(id).controlled) return true;
  return sectorState(SECTOR_IDS[idx - 1]).controlled;
}

/** 舰船/英雄按已控制的外星星区数量逐步解锁。 */
export function shipUnlocked(id) {
  if (!warUnlocked()) return false;
  const def = SHIPS[id];
  return !!def && conqueredCount() >= (def.unlockSectors || 0);
}

export function heroUnlocked(id) {
  if (!warUnlocked()) return false;
  const def = HEROES[id];
  return !!def && conqueredCount() >= (def.unlockSectors || 0);
}

export function chooseFaction(id) {
  if (!warUnlocked()) return { ok: false, reason: `累计完成 ${WAR.unlockExpeditions} 次探索并推进到第 ${WAR.unlockChapter} 章后开放战争线` };
  if (!FACTIONS[id]) return { ok: false, reason: '未知阵营' };
  const g = galacticState();
  if (g.faction === id) return { ok: false, reason: '已经是该阵营' };
  if (g.faction) {
    if ((g.credits || 0) < FACTION_SWITCH_COST.credits) return { ok: false, reason: `信用点不足（需 ${fmt(FACTION_SWITCH_COST.credits)}）` };
    if ((S.starCps || 0) < FACTION_SWITCH_COST.cps) return { ok: false, reason: `CPS 不足（需 ${fmt(FACTION_SWITCH_COST.cps)}）` };
    g.credits -= FACTION_SWITCH_COST.credits;
    S.starCps -= FACTION_SWITCH_COST.cps;
  }
  g.faction = id;
  save(S);
  dirty.expedition = true;
  toast(`${FACTIONS[id].icon} 已加入${FACTIONS[id].name}`);
  return { ok: true };
}

export function sectorState(id) {
  const g = galacticState();
  if (!g.sectors[id]) {
    const def = SECTOR_BY_ID[id];
    // v5.5（用户 12-16）：本地泡不再默认控制，所有星区都需进攻占领。
    g.sectors[id] = { controlled: false, garrison: def ? def.garrison : 0 };
  }
  return g.sectors[id];
}

export function controlledSectors() {
  return SECTORS.filter(s => sectorState(s.id).controlled);
}

export function fleetCount(id) {
  return galacticState().fleet[id] || 0;
}

export function heroPowerBonus() {
  const g = galacticState();
  return Object.keys(HEROES).reduce((sum, id) => sum + (g.heroes[id] ? (HEROES[id].power || 0) : 0), 0);
}
export function heroIncomeBonus() {
  const g = galacticState();
  return Object.keys(HEROES).reduce((sum, id) => sum + (g.heroes[id] ? (HEROES[id].income || 0) : 0), 0);
}
export function heroDeathStarBonus() {
  const g = galacticState();
  return Object.keys(HEROES).reduce((sum, id) => sum + (g.heroes[id] ? (HEROES[id].deathstar || 0) : 0), 0);
}

export function fleetPower() {
  const fleet = galacticState().fleet;
  const base = SHIP_IDS.reduce((sum, id) => sum + (fleet[id] || 0) * (SHIPS[id].power || 0), 0);
  const line = starLineBonusOf('fleet');
  return base * (1 + (line.power || 0)) * (1 + heroPowerBonus());
}

export function fleetCapacity() {
  const line = starLineBonusOf('fleet');
  return 6 + (line.capacity || 0) + barrackCapacityBonus() + (sectorState('local').controlled ? 1 : 0) + Math.round(researchMult('fleetCap') - 1);
}
export function fleetUsed() {
  return SHIP_IDS.reduce((sum, id) => sum + fleetCount(id), 0);
}

// v5.6：英雄编制上限由研究提升，基础可带 1 名。
export function heroCount() {
  return Object.values(galacticState().heroes || {}).filter(Boolean).length;
}
export function heroCapacity() {
  return 1 + Math.round(researchMult('heroCap') - 1);
}

// v5.7：兵营把线程产兵、兵员战力与船坞容量串成一条线。
export function barrackLevel() {
  return Math.max(0, Math.floor(Number(galacticState().barrackLv) || 0));
}
export function barrackMaxLevel() { return WAR.barrackMaxLv || 0; }
export function barrackCapacityBonus() {
  return Math.floor(barrackLevel() / (WAR.barrackCapacityEvery || 2));
}
export function barrackCost() {
  const lv = barrackLevel();
  const mul = Math.pow(WAR.barrackCostGrowth || 1, lv);
  return { credits: Math.round((WAR.barrackBaseCredits || 0) * mul), cps: Math.round((WAR.barrackBaseCps || 0) * mul) };
}
export function barrackPowerMult() { return 1 + barrackLevel() * (WAR.barrackPowerPerLv || 0); }
export function barrackLevyMult() { return 1 + barrackLevel() * (WAR.barrackLevyPerLv || 0); }

// v5.8：兵营内新增伤兵营 / 修复补能 / 转化训练。
export function woundedCount() {
  return Math.max(0, Math.floor(Number(galacticState().wounded) || 0));
}
export function drillLevel() {
  return Math.max(0, Math.floor(Number(galacticState().drillLv) || 0));
}
export function drillMaxLevel() { return WAR.drillMaxLv || 0; }
export function drillLevyMult() { return 1 + drillLevel() * (WAR.drillLevyPerLv || 0); }
export function drillCost() {
  const lv = drillLevel();
  const mul = Math.pow(WAR.drillCostGrowth || 1, lv);
  return { credits: Math.round((WAR.drillBaseCredits || 0) * mul), cps: Math.round((WAR.drillBaseCps || 0) * mul) };
}
export function drillUpgradeState() {
  const g = galacticState();
  const lv = drillLevel();
  const max = drillMaxLevel();
  const cost = drillCost();
  if (!warUnlocked()) return { disabled: true, reason: '战争线尚未开放', lv, max, cost };
  if (lv >= max) return { disabled: true, reason: `转化训练已满级（${lv}/${max}）`, lv, max, cost };
  if ((g.credits || 0) < cost.credits) return { disabled: true, reason: `信用点不足（需 ${fmt(cost.credits)}）`, lv, max, cost };
  if ((S.starCps || 0) < cost.cps) return { disabled: true, reason: `CPS 不足（需 ${fmt(cost.cps)}）`, lv, max, cost };
  return { disabled: false, reason: '', lv, max, cost };
}
export function upgradeDrill() {
  const st = drillUpgradeState();
  if (st.disabled) return { ok: false, reason: st.reason };
  const g = galacticState();
  g.credits -= st.cost.credits;
  S.starCps -= st.cost.cps;
  g.drillLv = st.lv + 1;
  save(S);
  dirty.expedition = true;
  return { ok: true, lv: g.drillLv };
}
export function energyRefillState() {
  const g = galacticState();
  const cost = WAR.energyRefillCredits || 0;
  const gain = WAR.energyRefillGain || 0;
  if (!warUnlocked()) return { disabled: true, reason: '战争线尚未开放', cost, gain };
  if ((g.credits || 0) < cost) return { disabled: true, reason: `信用点不足（需 ${fmt(cost)}）`, cost, gain };
  return { disabled: false, reason: '', cost, gain };
}
export function refillEnergy() {
  const st = energyRefillState();
  if (st.disabled) return { ok: false, reason: st.reason };
  const g = galacticState();
  g.credits -= st.cost;
  const s = starState();
  s.energy = Math.max(0, Number(s.energy) || 0) + st.gain;
  save(S);
  dirty.expedition = true;
  return { ok: true, energy: s.energy, gain: st.gain };
}
export function healWounded() {
  const g = galacticState();
  const s = starState();
  const wounded = woundedCount();
  if (wounded <= 0) return { ok: false, reason: '没有伤兵' };
  const room = Math.max(0, Math.floor(troopCap() - troopCount()));
  if (room <= 0) return { ok: false, reason: '兵员已达上限' };
  const cost = Math.max(1, WAR.woundedHealEnergy || 1);
  const energy = Math.max(0, Number(s.energy) || 0);
  const heal = Math.min(wounded, room, Math.floor(energy / cost));
  if (heal <= 0) return { ok: false, reason: `能量不足（每名伤兵需 ${cost} 能量）` };
  g.wounded = wounded - heal;
  g.troops = (g.troops || 0) + heal;
  s.energy = Math.max(0, energy - heal * cost);
  save(S);
  dirty.expedition = true;
  return { ok: true, healed: heal };
}
export function barrackUpgradeState() {
  const g = galacticState();
  const lv = barrackLevel();
  const max = barrackMaxLevel();
  const cost = barrackCost();
  if (!warUnlocked()) return { disabled: true, reason: '战争线尚未开放', lv, max, cost };
  if (lv >= max) return { disabled: true, reason: `兵营已满级（${lv}/${max}）`, lv, max, cost };
  if ((g.credits || 0) < cost.credits) return { disabled: true, reason: `信用点不足（需 ${fmt(cost.credits)}）`, lv, max, cost };
  if ((S.starCps || 0) < cost.cps) return { disabled: true, reason: `CPS 不足（需 ${fmt(cost.cps)}）`, lv, max, cost };
  return { disabled: false, reason: '', lv, max, cost };
}
export function upgradeBarrack() {
  const st = barrackUpgradeState();
  if (st.disabled) return { ok: false, reason: st.reason };
  const g = galacticState();
  g.credits -= st.cost.credits;
  S.starCps -= st.cost.cps;
  g.barrackLv = st.lv + 1;
  save(S);
  dirty.expedition = true;
  return { ok: true, lv: g.barrackLv };
}

export function shipCost(id) {
  const def = SHIPS[id];
  if (!def) return null;
  const line = starLineBonusOf('fleet');
  const discount = Math.max(0.2, 1 - (line.build || 0));
  return { credits: Math.round(def.credits * discount), cps: Math.round(def.cps * discount), durDays: def.durDays };
}

export function buildShip(id) {
  const st = shipBuildState(id);
  if (st.disabled) return { ok: false, reason: st.reason };
  const g = galacticState();
  const cost = st.cost;
  g.credits -= cost.credits;
  S.starCps -= cost.cps;
  g.builds.push({ id, doneDay: starState().day + cost.durDays, threadId: st.threadId });
  save(S);
  dirty.expedition = true;
  return { ok: true };
}

/** 船坞建造条件（UI 与 buildShip 共用）：容量、船坞空闲、空闲线程、资源。 */
export function shipBuildState(id) {
  if (!warUnlocked()) return { disabled: true, reason: '战争线尚未开放', cost: null };
  if (!faction()) return { disabled: true, reason: '请先选择阵营', cost: null };
  const def = SHIPS[id];
  if (!def) return { disabled: true, reason: '未知舰船', cost: null };
  if (!shipUnlocked(id)) return { disabled: true, reason: `尚未解锁（需先控制 ${def.unlockSectors} 个外星星区）`, cost: shipCost(id) };
  const cost = shipCost(id);
  if (fleetUsed() >= fleetCapacity()) return { disabled: true, reason: `舰队容量已满（${fleetCapacity()}）`, cost };
  const g = galacticState();
  if (g.builds.length > 0) return { disabled: true, reason: '船坞一次只能建造一艘舰船', cost };
  const free = freeStarThreads();
  if (!free.length) return { disabled: true, reason: '没有空闲星际线程（需 1 名空闲线程监造）', cost };
  if (g.credits < cost.credits) return { disabled: true, reason: `信用点不足（需 ${fmt(cost.credits)}）`, cost };
  if ((S.starCps || 0) < cost.cps) return { disabled: true, reason: `CPS 不足（需 ${fmt(cost.cps)}）`, cost };
  return { disabled: false, reason: '', cost, threadId: free[0] };
}

export function pendingBuilds() {
  return galacticState().builds.slice();
}

/** 进攻该星区所需的天数。 */
export function attackDays(id) {
  const def = SECTOR_BY_ID[id];
  return Math.max(0.1, Number(def && def.attackDays) || 1);
}

export function attackOf(id) {
  return galacticState().attacks[id] || null;
}

/** 进行中的进攻状态（剩余天数 / 进度百分比）。 */
export function attackInfo(id) {
  const a = attackOf(id);
  if (!a) return null;
  const day = starState().day;
  const total = Math.max(0.1, Number(a.durDays) || 1);
  const elapsed = Math.max(0, day - (Number(a.startDay) || 0));
  return {
    threadId: a.threadId,
    startDay: a.startDay,
    durDays: total,
    elapsed,
    remain: Math.max(0, total - elapsed),
    pct: Math.min(1, elapsed / total),
  };
}

/** 一次星区进攻可造成的伤害：舰队受「任务成功」加成，兵员吃兵营战力加成。 */
export function attackPower() {
  const war = starLineBonusOf('war');
  return fleetPower() * (1 + (war.success || 0)) + troopPower();
}

/** 帝国反攻时的我方防御：舰队受「反攻防御」加成，兵员吃兵营战力加成。 */
export function defensePower() {
  const war = starLineBonusOf('war');
  return fleetPower() * (1 + (war.defense || 0)) + troopPower();
}

export function attackSector(id) {
  if (!warUnlocked()) return { ok: false, reason: '战争线尚未开放' };
  if (!faction()) return { ok: false, reason: '请先选择阵营' };
  const def = SECTOR_BY_ID[id];
  if (!def) return { ok: false, reason: '未知星区' };
  if (!sectorUnlocked(id)) {
    const prev = SECTOR_BY_ID[SECTOR_IDS[SECTOR_IDS.indexOf(id) - 1]];
    return { ok: false, reason: `尚未解锁（需先控制${prev ? prev.name : '前一个星区'}）` };
  }
  const sec = sectorState(id);
  if (sec.controlled) return { ok: false, reason: '该星区已控制' };
  const g = galacticState();
  if (g.attacks[id]) return { ok: false, reason: '该星区正在进攻中' };
  const power = fleetPower();
  if (power <= 0) return { ok: false, reason: '舰队战力为 0，先建造舰船' };
  const free = freeStarThreads();
  if (!free.length) return { ok: false, reason: '没有空闲星际线程' };
  const day = starState().day;
  const durDays = attackDays(id);
  g.attacks[id] = { threadId: free[0], startDay: day, durDays };
  save(S);
  dirty.expedition = true;
  return { ok: true, started: true, threadId: free[0], durDays, doneDay: day + durDays };
}

export function recruitHero(id) {
  if (!warUnlocked()) return { ok: false, reason: '战争线尚未开放' };
  const def = HEROES[id];
  if (!def) return { ok: false, reason: '未知英雄' };
  if (!heroUnlocked(id)) return { ok: false, reason: `尚未解锁（需先控制 ${def.unlockSectors} 个外星星区）` };
  const g = galacticState();
  if (g.heroes[id]) return { ok: false, reason: '该英雄已加入' };
  if (heroCount() >= heroCapacity()) return { ok: false, reason: `英雄编制已满（${heroCount()}/${heroCapacity()}），请研究提升上限` };
  if (g.kyber < def.kyber) return { ok: false, reason: `凯伯不足（需 ${def.kyber}）` };
  g.kyber -= def.kyber;
  g.heroes[id] = true;
  save(S);
  dirty.expedition = true;
  return { ok: true };
}

export function sectorIncomePerSec() {
  const g = galacticState();
  if (g.deathStar.penalized && !g.deathStar.won) return 0;
  const war = starLineBonusOf('war');
  const mult = (1 + (war.income || 0)) * (1 + heroIncomeBonus()) * (g.deathStar.won ? 1 + WAR.assaultReward.income : 1);
  return controlledSectors().reduce((sum, s) => sum + s.income, 0) * mult;
}

// v5.5（第 25 轮）：军队资源「兵员」来源于已拥有的星际线程（每线程每日产出）。
//   用途：自动成为驻军，1 兵员 = WAR.troopPower 战力，与舰队一同计入进攻伤害与帝国反攻防御。
export function troopCount() {
  return galacticState().troops || 0;
}
export function troopPower() {
  return Math.floor(troopCount()) * (WAR.troopPower || 0) * barrackPowerMult();
}
export function troopLevyPerDay() {
  return ownedStarThreads().length * (WAR.troopLevyPerThreadDay || 0) * researchMult('troop') * barrackLevyMult() * drillLevyMult();
}
export function troopLevyPerSec() {
  return troopLevyPerDay() / SEC_PER_DAY;
}
// v5.8：兵营提供兵员上限；产兵消耗探索获得的能量。
export function troopCap() {
  return (WAR.troopCapBase || 0) + barrackLevel() * (WAR.troopCapPerLv || 0);
}

export function taskState(type) {
  return galacticState().tasks[type] || null;
}

// v5.0 反馈⑤：任务必须绑定空闲星际线程——被进行中任务占用的线程不能重复派遣。
export function taskBoundThreads() {
  const g = galacticState();
  return new Set(Object.values(g.tasks).flatMap(t => (t && t.threadIds) || []));
}
export function attackBoundThreads() {
  const g = galacticState();
  return new Set(Object.values(g.attacks || {}).map(a => a && a.threadId).filter(Boolean));
}
export function buildBoundThreads() {
  const g = galacticState();
  return new Set((g.builds || []).map(b => b && b.threadId).filter(Boolean));
}
export function freeStarThreads() {
  const bound = taskBoundThreads();
  const attacking = attackBoundThreads();
  const building = buildBoundThreads();
  return ownedStarThreads()
    // v5.0：只有空闲线程可执行任务——已分配航线/上阵的线程不参与派遣。
    .filter(x => !x.t.active && !bound.has(x.def.id) && !attacking.has(x.def.id) && !building.has(x.def.id) && !starThreadResting(x.t))
    .map(x => x.def.id);
}

export function startStarTask(type) {
  if (!starTasksUnlocked()) return { ok: false, reason: '首次征召后开放星际任务' };
  const def = STAR_TASKS[type];
  if (!def) return { ok: false, reason: '未知任务' };
  const g = galacticState();
  if (g.tasks[type]) return { ok: false, reason: '该任务正在进行' };
  const need = def.threads || 1;
  const free = freeStarThreads();
  if (free.length < need) return { ok: false, reason: `需 ${need} 名空闲星际线程（当前 ${free.length}）` };
  if ((S.starCps || 0) < (def.cps || 0)) return { ok: false, reason: `星际燃料 CPS 不足（需 ${fmt(def.cps)}）` };
  S.starCps -= def.cps || 0;
  g.tasks[type] = { startDay: starState().day, durDays: def.durDays, threadIds: free.slice(0, need) };
  save(S);
  dirty.expedition = true;
  return { ok: true };
}

function taskResLabel(key) {
  return (BALANCE.starRes && BALANCE.starRes.labels && BALANCE.starRes.labels[key]) || key;
}

function grantTaskReward(reward) {
  const parts = [];
  if (reward.starCore) {
    starState().starCore += reward.starCore;
    parts.push(`星核 +${reward.starCore}`);
  }
  if (reward.starRes) {
    const n = Math.round(reward.starRes.n);
    // v5.7（用户 12-18）：未解锁跃迁时，星资源任务奖励折算为燃料，避免提前囤积无用资源。
    if (relativityComplete(S)) {
      S.starRes = S.starRes || {};
      S.starRes[reward.starRes.key] = (S.starRes[reward.starRes.key] || 0) + n;
      parts.push(`${taskResLabel(reward.starRes.key)} +${n}`);
    } else {
      S.starCps = (S.starCps || 0) + n;
      parts.push(`燃料 CPS +${n}`);
    }
  }
  return parts.join('、');
}

export function deathStarStatus() {
  const g = galacticState();
  return {
    revealed: expeditionsDone() >= WAR.deathStarRevealExpeditions && chapterAtLeast(WAR.deathStarRevealChapter, S),
    progress: g.deathStar.progress,
    won: g.deathStar.won,
    penalized: g.deathStar.penalized,
    goal: WAR.deathStarGoal,
    phases: DEATH_STAR_PHASES,
    canAssault: chapterAtLeast(WAR.assaultChapter, S)
      && controlledSectors().length >= WAR.assaultSectors
      && fleetPower() >= WAR.assaultFleetPower,
  };
}

/** 敌方卷土重来：以目标星区原始守军 + 章节/晋升压迫感作为反攻战力。 */
export function raidPowerFor(sectorId) {
  const def = SECTOR_BY_ID[sectorId];
  const chapter = parseInt(String(S.chapter || '1'), 10) || 1;
  return (def ? def.garrison : 0) + chapter * 20 + (S.prestige || 0) * 5;
}

function raidTarget() {
  const targets = controlledSectors().filter(s => s.id !== 'local');
  return targets.length ? targets[targets.length - 1] : null;
}

function raidLoss(raid, unanswered = false) {
  const g = galacticState();
  const def = SECTOR_BY_ID[raid && raid.sectorId];
  const sec = def ? sectorState(raid.sectorId) : null;
  if (sec) {
    sec.controlled = false;
    sec.garrison = Math.ceil((def.garrison || 0) * 0.5);
  }
  g.credits = Math.floor((g.credits || 0) * 0.9);
  const before = Number(g.troops) || 0;
  g.troops = Math.floor(before * (1 - (WAR.raidTroopLoss || 0.3)));
  const lostTroops = Math.max(0, before - g.troops);
  const woundedGain = Math.floor(lostTroops * (WAR.raidWoundedShare || 0.5));
  g.wounded = Math.max(0, (Number(g.wounded) || 0) + woundedGain);
  const name = def ? def.name : '星区';
  log(unanswered
    ? `敌方卷土重来：未在期限内迎战，${name} 失守，兵员损失 30%（伤兵 +${woundedGain}），信用点被掠夺 10%`
    : `敌方卷土重来：${name} 失守，兵员损失 30%（伤兵 +${woundedGain}），信用点被掠夺 10%`, 'bad');
  toast(`⚠️ 敌方卷土重来：${name} 失守`);
}

/** 刷出敌方卷土重来任务：玩家须在期限内主动迎战，逾期默认判负。 */
function startRaid(day) {
  const g = galacticState();
  g.lastRaidDay = day;
  const target = raidTarget();
  if (!target) return;
  const power = raidPowerFor(target.id);
  const days = WAR.raidResponseDays || 3;
  g.raid = { sectorId: target.id, power, startDay: day, dueDay: day + days };
  log(`敌方卷土重来任务：${target.name} 告急（来袭 ${fmt(power)}），${days} 天内迎战，逾期默认失守`, 'bad');
  toast(`⚠️ 敌方卷土重来：${target.name} 告急，请前往星球大战迎战`);
}

/** 玩家主动迎战当前的反攻任务。不应战到期限会在 tickGalactic 里默认判负。 */
export function fightRaid() {
  const g = galacticState();
  const raid = g.raid;
  if (!raid) return { ok: false, reason: '当前没有待迎战的敌方卷土重来' };
  const def = SECTOR_BY_ID[raid.sectorId];
  const sec = def ? sectorState(raid.sectorId) : null;
  if (!sec || !sec.controlled) {
    g.raid = null;
    save(S);
    dirty.expedition = true;
    return { ok: true, won: false };
  }
  const defense = defensePower();
  const won = defense >= raid.power;
  if (won) {
    g.raidsRepelled = (g.raidsRepelled || 0) + 1;
    log(`敌方卷土重来被击退：防御 ${fmt(defense)} ≥ 来袭 ${fmt(raid.power)}`, 'good');
    toast(`🛡️ 敌方卷土重来被击退（防御 ${fmt(defense)}）`);
  } else {
    raidLoss(raid);
  }
  g.raid = null;
  save(S);
  dirty.expedition = true;
  return { ok: true, won };
}

export function assaultDeathStar() {
  const st = deathStarStatus();
  if (!st.revealed) return { ok: false, reason: `累计完成 ${WAR.deathStarRevealExpeditions} 次探索并推进到第 ${WAR.deathStarRevealChapter} 章后揭示死星` };
  if (!chapterAtLeast(WAR.assaultChapter, S)) return { ok: false, reason: `第 ${WAR.assaultChapter} 章开放死星攻坚` };
  if (st.won) return { ok: false, reason: '死星已被摧毁' };
  if (controlledSectors().length < WAR.assaultSectors) return { ok: false, reason: `需控制至少 ${WAR.assaultSectors} 个星区` };
  if (fleetPower() < WAR.assaultFleetPower) return { ok: false, reason: `舰队战力不足（需 ${WAR.assaultFleetPower}，当前 ${Math.round(fleetPower())}）` };
  const g = galacticState();
  g.deathStar.assaulted = true; // 第 9 章 OR 路径：参与过攻坚即可推进
  const bonus = 1 + starLineBonusOf('war').deathstar + heroDeathStarBonus();
  const power = fleetPower() * bonus;
  const need = DEATH_STAR_PHASES[DEATH_STAR_PHASES.length - 1].power;
  if (power < need) {
    // 失败：损失 30% 舰船，死星进度 +20
    for (const id of SHIP_IDS) g.fleet[id] = Math.floor((g.fleet[id] || 0) * (1 - WAR.assaultLossOnFail));
    g.deathStar.progress = Math.min(WAR.deathStarGoal, g.deathStar.progress + WAR.assaultProgressOnFail);
    save(S);
    dirty.expedition = true;
    return { ok: false, reason: '攻坚失败：舰队战力不足，损失 30% 舰船' };
  }
  g.deathStar.won = true;
  g.deathStar.phase = DEATH_STAR_PHASES.length;
  g.kyber += WAR.assaultReward.kyber;
  g.credits += WAR.assaultReward.credits || 0;
  if (WAR.assaultReward.starCore) addStarCore(WAR.assaultReward.starCore);
  save(S);
  dirty.expedition = true;
  toast('💥 死星已被摧毁');
  return { ok: true };
}

/** 帧推进：信用点、建造、任务、反攻、死星。 */
export function tickGalactic(dt) {
  const g = galacticState();
  const st = starState();
  const day = starState().day;
  let changed = false;
  const income = sectorIncomePerSec();
  if (income > 0) g.credits += income * dt;
  // 兵员由已拥有的星际线程逐日产出；受兵营上限与能量限制（1 能量/兵员）。
  const levySec = troopLevyPerSec();
  if (levySec > 0) {
    const cost = WAR.troopEnergyCost || 1;
    const room = Math.max(0, troopCap() - (g.troops || 0));
    const energy = Math.max(0, Number(st.energy) || 0);
    const gain = Math.min(levySec * dt, room, energy / cost);
    if (gain > 0) {
      g.troops = (g.troops || 0) + gain;
      st.energy = Math.max(0, energy - gain * cost);
    }
  }
  // 星区进攻：按在线游戏天推进，到期结算并释放所占线程。
  for (const [sid, a] of Object.entries(g.attacks || {})) {
    if (!a) { delete g.attacks[sid]; continue; }
    if (day - (Number(a.startDay) || 0) < (Number(a.durDays) || 1)) continue;
    delete g.attacks[sid];
    const def = SECTOR_BY_ID[sid];
    const sec = sectorState(sid);
    if (!def || sec.controlled) { changed = true; continue; }
    const damage = attackPower();
    sec.garrison = Math.max(0, (Number(sec.garrison) || def.garrison || 0) - damage);
    if (sec.garrison <= 0) {
      sec.controlled = true;
      toast(`⚔️ 已控制星区：${def.name}`);
      log(`进攻结束：已控制星区 ${def.name}`, 'good');
    } else {
      log(`进攻结束：${def.name} 未攻克，敌方剩余兵员 ${fmt(sec.garrison)}`, 'bad');
    }
    changed = true;
  }
  // 建造完成
  if (g.builds.length) {
    const done = g.builds.filter(b => b.doneDay <= day);
    if (done.length) {
      g.builds = g.builds.filter(b => b.doneDay > day);
      for (const b of done) g.fleet[b.id] = (g.fleet[b.id] || 0) + 1;
      changed = true;
    }
  }
  // 基础任务完成
  for (const [type, task] of Object.entries(g.tasks)) {
    const def = STAR_TASKS[type];
    if (!def || !task) continue;
    if (day - task.startDay < task.durDays) continue;
    delete g.tasks[type];
    const gained = grantTaskReward(def.reward);
    // v5.0 反馈②：任务结束后绑定线程进入休息——下线并记录恢复游戏天，期间不可再派遣/上阵。
    const st = starState();
    for (const tid of (task.threadIds || [])) {
      const t = st.threads[tid];
      if (!t) continue;
      t.active = false;
      t.restUntilDay = Math.max(Number(t.restUntilDay) || 0, day + (def.restDays || 0));
    }
    log(`星际任务「${def.name}」完成：${gained}`, 'good');
    changed = true;
  }
  // 敌方卷土重来：先刷出待迎战任务；到期限未迎战默认判负。
  if (g.raid) {
    const sec = SECTOR_BY_ID[g.raid.sectorId] ? sectorState(g.raid.sectorId) : null;
    if (!sec || !sec.controlled) {
      g.raid = null;
      changed = true;
    } else if (day >= g.raid.dueDay) {
      raidLoss(g.raid, true);
      g.raid = null;
      changed = true;
    }
  } else if (g.faction && chapterAtLeast(WAR.raidMinChapter, S)) {
    const wait = WAR.raidIntervalDays - (day - g.lastRaidDay);
    if (wait <= 0) {
      startRaid(day);
      changed = true;
    } else if (wait <= (WAR.raidHintLeadDays || 5) && wait > (WAR.raidCountdownDays || 3) && g.raidHintAt !== g.lastRaidDay) {
      // 不显示具体倒计时，只通过日志给出一条隐晦的预警。
      log('星图边缘传来零星的舰队信号，似乎有什么正在集结……');
      g.raidHintAt = g.lastRaidDay;
      changed = true;
    }
  }
  // 死星进度
  if (expeditionsDone() >= WAR.deathStarRevealExpeditions && chapterAtLeast(WAR.deathStarRevealChapter, S) && !g.deathStar.won) {
    // 1 游戏天 = 600s：每游戏天 +2 进度
    g.deathStar.progress = Math.min(WAR.deathStarGoal, g.deathStar.progress + WAR.deathStarPerDay * (dt / SEC_PER_DAY));
    // 进度连续增长不置脏（避免每帧重建面板）；面板由星际系统节流刷新。
    if (g.deathStar.progress >= WAR.deathStarGoal && !g.deathStar.penalized) {
      g.deathStar.penalized = true;
      changed = true;
      const targets = controlledSectors().filter(s => s.id !== 'local');
      if (targets.length) {
        const lost = targets[targets.length - 1];
        sectorState(lost.id).controlled = false;
        sectorState(lost.id).garrison = Math.ceil(lost.garrison * 0.5);
      }
      log('死星能量充满：帝国增强，星区收益停摆，需在第 9 章攻坚', 'bad');
      toast('💀 死星能量充满：星区收益停摆');
    }
  }
  return changed;
}
