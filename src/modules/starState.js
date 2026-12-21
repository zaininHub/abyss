// v5.0 星际运行时状态（懒初始化，不 bump SAVE_VERSION）。
// 所有字段按需补齐；旧档无需迁移。
// 跨晋升保留：S.starchart / S.galactic 不在 RUN_RESET_KEYS 中，晋升时原样保留。
import { S } from '../state.js';
import { emptyAlbum, normalizeAlbum } from '../data/gachaAlbum.js';
import { STAR_THREAD_BY_ID } from '../data/starThreads.js';

export const STAR_UNLOCK = Object.freeze({
  fleet: 8,
  war: 12,
  tech: 16,
  deathStar: 24,
});

function defaultLines() {
  return {
    explore: { lv: 1, points: 0 },
    fleet:   { lv: 0, points: 0 },
    war:     { lv: 0, points: 0 },
    tech:    { lv: 0, points: 0 },
  };
}

/** 星际主状态：探索天数、燃料、星核、抽卡、线程、线路。 */
export function starState() {
  if (!S.starchart || typeof S.starchart !== 'object') S.starchart = {};
  const st = S.starchart;
  if (!Number.isFinite(st.day)) st.day = 0;
  if (typeof st.fuelUnlocked !== 'boolean') st.fuelUnlocked = !!S.fuelMode;
  if (!st.papers || typeof st.papers !== 'object') st.papers = {};
  if (!Number.isFinite(st.starCore)) st.starCore = 0;
  // v5.8：兵营产兵消耗能量，能量来源为星际探索；旧档按已完成探索次数补发。
  if (!Number.isFinite(st.energy)) st.energy = Math.max(0, (Number(S.expeditionsDone) || 0) * 10);
  if (!st.gacha || typeof st.gacha !== 'object') {
    st.gacha = { pity5: 0, pity4: 0, total: 0, seed: 0, owned: {} };
  }
  const g = st.gacha;
  if (!Number.isFinite(g.pity5)) g.pity5 = 0;
  if (!Number.isFinite(g.pity4)) g.pity4 = 0;
  if (!Number.isFinite(g.total)) g.total = 0;
  if (!Number.isFinite(g.seed)) g.seed = 0;
  if (!g.owned || typeof g.owned !== 'object') g.owned = {};
  if (!g.album || typeof g.album !== 'object') g.album = emptyAlbum();
  else g.album = normalizeAlbum(g.album);
  // 旧档回填：线程图册可从已拥有线程逐只还原；资源/虚空没有历史可还原，留空等待新抽卡。
  if (!Object.keys(g.album.threads).length) {
    for (const id of Object.keys(g.owned || {})) if (STAR_THREAD_BY_ID[id]) g.album.threads[id] = true;
  }
  if (!st.threads || typeof st.threads !== 'object') st.threads = {};
  // v5.0：线程新增「航线」字段——空字符串 = 空闲；旧档已上阵线程回填原线路。
  for (const [id, t] of Object.entries(st.threads)) {
    if (!t || typeof t !== 'object') continue;
    if (typeof t.line !== 'string') t.line = t.active ? (STAR_THREAD_BY_ID[id] ? STAR_THREAD_BY_ID[id].line : '') : '';
    if (typeof t.active !== 'boolean') t.active = !!t.line;
  }
  if (!st.lines || typeof st.lines !== 'object') st.lines = defaultLines();
  for (const [id, def] of Object.entries(defaultLines())) {
    if (!st.lines[id] || typeof st.lines[id] !== 'object') st.lines[id] = def;
    if (!Number.isFinite(st.lines[id].lv)) st.lines[id].lv = def.lv;
    if (!Number.isFinite(st.lines[id].points)) st.lines[id].points = 0;
  }
  if (typeof st.supplyCut !== 'boolean') st.supplyCut = false;
  return st;
}

/** 战争线状态。 */
export function galacticState() {
  if (!S.galactic || typeof S.galactic !== 'object') S.galactic = {};
  const g = S.galactic;
  if (g.faction === undefined) g.faction = null;
  if (!Number.isFinite(g.credits)) g.credits = 0;
  if (!Number.isFinite(g.kyber)) g.kyber = 0;
  if (!Number.isFinite(g.troops)) g.troops = 0; // v5.5：兵员（军队资源，来自星际线程）
  if (!Number.isFinite(g.barrackLv)) g.barrackLv = 0; // v5.7：兵营等级（军事转化升级）
  if (!g.sectors || typeof g.sectors !== 'object') g.sectors = {};
  if (!g.fleet || typeof g.fleet !== 'object') g.fleet = {};
  if (!g.heroes || typeof g.heroes !== 'object') g.heroes = {};
  if (!Array.isArray(g.builds)) g.builds = [];
  if (!g.attacks || typeof g.attacks !== 'object') g.attacks = {}; // v5.5：进行中的星区进攻
  if (!g.tasks || typeof g.tasks !== 'object') g.tasks = {};
  if (!Number.isFinite(g.lastRaidDay)) g.lastRaidDay = 0;
  if (!Number.isFinite(g.raidsRepelled)) g.raidsRepelled = 0;
  if (g.raid === undefined) g.raid = null; // v5.8：待迎战的敌方卷土重来任务
  if (g.raid && typeof g.raid !== 'object') g.raid = null;
  if (!Number.isFinite(g.raidHintAt)) g.raidHintAt = -1; // 上一次已给出隐晦反攻预警的 lastRaidDay
  if (!Number.isFinite(g.wounded)) g.wounded = 0; // 伤兵营
  if (!Number.isFinite(g.drillLv)) g.drillLv = 0; // 转化训练等级
  if (!g.deathStar || typeof g.deathStar !== 'object') g.deathStar = { progress: 0, phase: 0, won: false, penalized: false, assaulted: false };
  const ds = g.deathStar;
  if (!Number.isFinite(ds.progress)) ds.progress = 0;
  if (!Number.isFinite(ds.phase)) ds.phase = 0;
  if (typeof ds.won !== 'boolean') ds.won = false;
  if (typeof ds.penalized !== 'boolean') ds.penalized = false;
  if (typeof ds.assaulted !== 'boolean') ds.assaulted = false;
  return g;
}

export function starCoreCount() {
  return starState().starCore || 0;
}
export function addStarCore(n) {
  const st = starState();
  st.starCore = Math.max(0, (st.starCore || 0) + (Number(n) || 0));
  return st.starCore;
}

export function expeditionsDone() {
  return Number(S.expeditionsDone) || 0;
}
// v5.0 反馈：抽卡不再按固定探索次数一次性解锁——先拿到星核才出现征召。
//   花光星核后（已有抽卡记录）仍保留入口，避免「用完就消失」。
export function gachaUnlocked() {
  const st = starState();
  return (st.starCore || 0) > 0 || ((st.gacha && st.gacha.total) || 0) > 0;
}
// v5.0 反馈⑤：星际任务在「首次征召」后才解锁；任务还需绑定星际线程。
export function starTasksUnlocked() {
  return (((starState().gacha && starState().gacha.total) || 0) > 0);
}
export function fleetUnlocked() { return expeditionsDone() >= STAR_UNLOCK.fleet; }
export function warLineUnlocked() { return expeditionsDone() >= STAR_UNLOCK.war; }
export function techLineUnlocked() { return expeditionsDone() >= STAR_UNLOCK.tech; }
export function deathStarRevealed() { return expeditionsDone() >= STAR_UNLOCK.deathStar; }
