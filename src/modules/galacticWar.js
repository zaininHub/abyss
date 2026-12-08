// v5.0 战争线：阵营 / 星区 / 舰队 / 帝国反攻 / 死星。
// 只使用星际内部货币（信用点 / 凯伯 / CPS），不产出任何大世界资源。
import { S, save } from '../state.js';
import { fmt, spendRes, gainRes, researchMult } from './economy.js';
import { log, toast, dirty } from '../core/runtime.js';
import { chapterAtLeast } from '../core/chapterGates.js';
import { SEC_PER_DAY } from '../core/time.js';
import { galacticState, starState, expeditionsDone, starTasksUnlocked } from './starState.js';
import {
  FACTIONS, FACTION_SWITCH_COST, SECTORS, SECTOR_BY_ID, SHIPS, SHIP_IDS,
  HEROES, WAR, STAR_TASKS, DEATH_STAR_PHASES,
} from '../data/galacticWar.js';
import { starLineBonusOf, ownedStarThreads, starThreadResting } from './starThreads.js';
import { BALANCE } from '../data/balance.js';

export function warUnlocked() {
  return expeditionsDone() >= WAR.unlockExpeditions && chapterAtLeast(WAR.unlockChapter, S);
}

export function faction() { return galacticState().faction; }

export function chooseFaction(id) {
  if (!warUnlocked()) return { ok: false, reason: `累计完成 ${WAR.unlockExpeditions} 次探索并推进到第 ${WAR.unlockChapter} 章后开放战争线` };
  if (!FACTIONS[id]) return { ok: false, reason: '未知阵营' };
  const g = galacticState();
  if (g.faction === id) return { ok: false, reason: '已经是该阵营' };
  if (g.faction) {
    if ((S.ep || 0) < FACTION_SWITCH_COST.ep) return { ok: false, reason: `EP 不足（需 ${fmt(FACTION_SWITCH_COST.ep)}）` };
    if ((g.credits || 0) < FACTION_SWITCH_COST.credits) return { ok: false, reason: `信用点不足（需 ${fmt(FACTION_SWITCH_COST.credits)}）` };
    if ((S.starCps || 0) < FACTION_SWITCH_COST.cps) return { ok: false, reason: `CPS 不足（需 ${fmt(FACTION_SWITCH_COST.cps)}）` };
    S.ep -= FACTION_SWITCH_COST.ep; spendRes('ep', FACTION_SWITCH_COST.ep);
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
    g.sectors[id] = { controlled: !def || def.garrison <= 0, garrison: def ? def.garrison : 0 };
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
  return base * (1 + (line.power || 0)) * (1 + heroPowerBonus()) * researchMult('fleet');
}

export function fleetCapacity() {
  const line = starLineBonusOf('fleet');
  return 6 + (line.capacity || 0) + (sectorState('local').controlled ? 1 : 0);
}
export function fleetUsed() {
  return SHIP_IDS.reduce((sum, id) => sum + fleetCount(id), 0);
}

export function shipCost(id) {
  const def = SHIPS[id];
  if (!def) return null;
  const line = starLineBonusOf('fleet');
  const discount = Math.max(0.2, 1 - (line.build || 0));
  return { credits: Math.round(def.credits * discount), cps: Math.round(def.cps * discount), durDays: def.durDays };
}

export function buildShip(id) {
  if (!warUnlocked()) return { ok: false, reason: '战争线尚未开放' };
  if (!faction()) return { ok: false, reason: '请先选择阵营' };
  const def = SHIPS[id];
  if (!def) return { ok: false, reason: '未知舰船' };
  if (fleetUsed() >= fleetCapacity()) return { ok: false, reason: `舰队容量已满（${fleetCapacity()}）` };
  const cost = shipCost(id);
  const g = galacticState();
  if (g.credits < cost.credits) return { ok: false, reason: `信用点不足（需 ${fmt(cost.credits)}）` };
  if ((S.starCps || 0) < cost.cps) return { ok: false, reason: `CPS 不足（需 ${fmt(cost.cps)}）` };
  g.credits -= cost.credits;
  S.starCps -= cost.cps;
  g.builds.push({ id, doneDay: starState().day + cost.durDays });
  save(S);
  dirty.expedition = true;
  return { ok: true };
}

export function pendingBuilds() {
  return galacticState().builds.slice();
}

export function attackSector(id) {
  if (!warUnlocked()) return { ok: false, reason: '战争线尚未开放' };
  if (!faction()) return { ok: false, reason: '请先选择阵营' };
  const def = SECTOR_BY_ID[id];
  const sec = sectorState(id);
  if (!def) return { ok: false, reason: '未知星区' };
  if (sec.controlled) return { ok: false, reason: '该星区已控制' };
  const power = fleetPower();
  if (power <= 0) return { ok: false, reason: '舰队战力为 0，先建造舰船' };
  const war = starLineBonusOf('war');
  const damage = power * (1 + (war.success || 0));
  sec.garrison = Math.max(0, sec.garrison - damage);
  if (sec.garrison <= 0) {
    sec.controlled = true;
    toast(`⚔️ 已控制星区：${def.name}`);
  }
  save(S);
  dirty.expedition = true;
  return { ok: true, controlled: sec.controlled, garrison: sec.garrison };
}

export function recruitHero(id) {
  if (!warUnlocked()) return { ok: false, reason: '战争线尚未开放' };
  const def = HEROES[id];
  if (!def) return { ok: false, reason: '未知英雄' };
  const g = galacticState();
  if (g.heroes[id]) return { ok: false, reason: '该英雄已加入' };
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

export function taskState(type) {
  return galacticState().tasks[type] || null;
}

// v5.0 反馈⑤：任务必须绑定空闲星际线程——被进行中任务占用的线程不能重复派遣。
export function taskBoundThreads() {
  const g = galacticState();
  return new Set(Object.values(g.tasks).flatMap(t => (t && t.threadIds) || []));
}
export function freeStarThreads() {
  const bound = taskBoundThreads();
  return ownedStarThreads()
    // v5.0：只有空闲线程可执行任务——已分配航线/上阵的线程不参与派遣。
    .filter(x => !x.t.active && !bound.has(x.def.id) && !starThreadResting(x.t))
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
    S.starRes = S.starRes || {};
    const n = Math.round(reward.starRes.n * researchMult('starres'));
    S.starRes[reward.starRes.key] = (S.starRes[reward.starRes.key] || 0) + n;
    parts.push(`${taskResLabel(reward.starRes.key)} +${n}`);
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

function resolveRaid(day) {
  const g = galacticState();
  g.lastRaidDay = day;
  if (!g.faction) return;
  const chapter = parseInt(String(S.chapter || '1'), 10) || 1;
  if (chapter < WAR.raidMinChapter) return;
  const raidPower = 30 + chapter * 20 + (S.prestige || 0) * 5;
  const war = starLineBonusOf('war');
  const defense = fleetPower() * (1 + (war.defense || 0));
  const targets = controlledSectors().filter(s => s.id !== 'local');
  if (!targets.length) return;
  if (defense >= raidPower) {
    g.raidsRepelled = (g.raidsRepelled || 0) + 1;
    log(`帝国反攻被击退：防御 ${fmt(defense)} ≥ 来袭 ${fmt(raidPower)}`, 'good');
    return;
  }
  const lost = targets[targets.length - 1];
  const sec = sectorState(lost.id);
  sec.controlled = false;
  sec.garrison = Math.ceil(lost.garrison * 0.5);
  g.credits = Math.floor(g.credits * 0.9);
  log(`帝国反攻：${lost.name} 失守，信用点被掠夺 10%`, 'bad');
  toast(`⚠️ 帝国反攻：${lost.name} 失守`);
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
  S.es = (S.es || 0) + WAR.assaultReward.es;
  gainRes('es', WAR.assaultReward.es);
  S.vs = (S.vs || 0) + WAR.assaultReward.vs;
  save(S);
  dirty.expedition = true;
  toast('💥 死星已被摧毁');
  return { ok: true };
}

/** 帧推进：信用点、建造、任务、反攻、死星。 */
export function tickGalactic(dt) {
  const g = galacticState();
  const day = starState().day;
  let changed = false;
  const income = sectorIncomePerSec();
  if (income > 0) g.credits += income * dt;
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
  // 帝国反攻
  if (g.faction && chapterAtLeast(WAR.raidMinChapter, S) && day - g.lastRaidDay >= WAR.raidIntervalDays) {
    resolveRaid(day);
    changed = true;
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
