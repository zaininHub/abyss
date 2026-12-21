// v5.0 星际线程：独立线程池（参考宗室），只吃 CPS、只产线路进度。
// 不占本职班组、不与宗室抢人；断供停产、恢复自动继续。
import { S, save } from '../state.js';
import { fmt } from './economy.js';
import { log, toast, dirty } from '../core/runtime.js';
import { starState, expeditionsDone } from './starState.js';
import { chapterAtLeast } from '../core/chapterGates.js';
import { STAR_THREADS, STAR_THREAD_BY_ID, starThreadOutput, starThreadDrain } from '../data/starThreads.js';
import { STAR_LINES, STAR_LINE_BY_ID, lineUpgradeCost, lineSlots, lineBonus, MAX_LINE_LEVEL } from '../data/starLines.js';
import { moodMultFor } from '../data/threads.js';

// v5.0 反馈：班组「星际」子页参考宗室——真正拥有星际线程后才出现。
export function starThreadsUnlocked() { return ownedStarThreads().length > 0; }

export function ownedStarThreads() {
  const st = starState();
  return STAR_THREADS
    .filter(def => st.threads[def.id])
    .map(def => ({ def, t: st.threads[def.id] }));
}

export function starLineState(lineId) {
  const st = starState();
  const l = st.lines[lineId];
  return l || { lv: 0, points: 0 };
}

export function starLineUnlocked(lineId) {
  return starLineLockReason(lineId) === '';
}

/** 线路未解锁原因（空字符串 = 已解锁）；按「章节 → 探索次数 → 前一条线路 Lv.1」逐级校验。 */
export function starLineLockReason(lineId) {
  const idx = STAR_LINES.findIndex(l => l.id === lineId);
  const def = STAR_LINE_BY_ID[lineId];
  if (!def || idx < 0) return '未知航线';
  // v5.0 反馈：参考宗教——剧情（章节）与探索里程碑双条件，未到章不提前出现。
  if (!chapterAtLeast(def.chapter || 1, S)) return `第 ${def.chapter} 章开放`;
  if (expeditionsDone() < def.unlock) return `累计完成 ${def.unlock} 次探索后开放`;
  // v5.5（用户 12-16）：线路逐步解锁——需先将前一条线路升至 Lv.1（旧档已升级过的线路不回退）。
  if (idx > 0) {
    const prev = STAR_LINES[idx - 1];
    const ownLv = starLineState(lineId).lv || 0;
    const prevLv = starLineState(prev.id).lv || 0;
    if (ownLv < 1 && prevLv < 1) return `需先将「${prev.name}」线升至 Lv.1`;
  }
  return '';
}

export function starLineSlots(lineId) {
  return lineSlots(starLineState(lineId).lv);
}

export function starLineBonusOf(lineId) {
  return lineBonus(lineId, starLineState(lineId).lv);
}

/** 线程当前分配的航线（'' = 空闲）。 */
export function starThreadLine(def, t) {
  return (t && typeof t.line === 'string' && t.line) || '';
}

export function activeStarThreadsInLine(lineId) {
  return ownedStarThreads().filter(x => starThreadLine(x.def, x.t) === lineId && x.t.active && !starThreadResting(x.t));
}

// 任务占用的线程不可调整航线（任务绑定期间视为在岗）。
function taskBound(id) {
  const g = S.galactic;
  if (!g || !g.tasks) return false;
  return Object.values(g.tasks).some(t => t && Array.isArray(t.threadIds) && t.threadIds.includes(id));
}

// 星区进攻同样占用线程：进攻结束（结算）后才释放。
function attackBound(id) {
  const g = S.galactic;
  if (!g || !g.attacks) return false;
  return Object.values(g.attacks).some(a => a && a.threadId === id);
}

// v5.0 反馈②：任务结束后的线程休息（按在线游戏天）。
export function starThreadRestDays(t) {
  return Math.max(0, (Number(t && t.restUntilDay) || 0) - starState().day);
}
export function starThreadResting(t) { return starThreadRestDays(t) > 0; }

export function starThreadEffectiveOutput(def, t) {
  return starThreadOutput(def, t) * moodMultFor({ mood: t.mood });
}

export function starDrainPerSec() {
  return ownedStarThreads()
    .filter(x => x.t.active && !starThreadResting(x.t))
    .reduce((sum, { def, t }) => sum + starThreadDrain(def, t), 0);
}

export function starLinePerSec(lineId) {
  return activeStarThreadsInLine(lineId)
    .reduce((sum, { def, t }) => sum + starThreadEffectiveOutput(def, t), 0);
}

/**
 * 给星际线程分配航线（参考班组的岗位下拉）：
 *   lineId='' → 空闲；否则上阵到指定线路，需线路已解锁且有空槽。
 */
export function assignStarThreadLine(id, lineId) {
  const st = starState();
  const t = st.threads[id];
  const def = STAR_THREAD_BY_ID[id];
  if (!def || !t) return { ok: false, reason: '尚未拥有该星际线程' };
  if (taskBound(id)) return { ok: false, reason: '线程正在执行星际任务，无法调整航线' };
  if (attackBound(id)) return { ok: false, reason: '线程正在执行星区进攻，无法调整航线' };
  const rest = starThreadRestDays(t);
  if (rest > 0) return { ok: false, reason: `线程休息中（还需 ${Math.ceil(rest)} 天）` };
  if (!lineId) {
    t.line = '';
    t.active = false;
    save(S);
    dirty.expedition = true;
    return { ok: true, line: '' };
  }
  const line = STAR_LINE_BY_ID[lineId];
  if (!line) return { ok: false, reason: '未知航线' };
  if (!starLineUnlocked(lineId)) {
    const reason = starLineLockReason(lineId);
    return { ok: false, reason: `「${line.name}」线尚未解锁：${reason}` };
  }
  const slots = starLineSlots(lineId);
  const used = activeStarThreadsInLine(lineId).filter(x => x.def.id !== id).length;
  if (used >= slots) return { ok: false, reason: `「${line.name}」线槽位已满（${slots} 个），先升级线路` };
  t.line = lineId;
  t.active = true;
  save(S);
  dirty.expedition = true;
  return { ok: true, line: lineId };
}

/** 线路升级：消耗该线进度点。返回 { ok, lv }。 */
export function upgradeStarLine(lineId) {
  const def = STAR_LINE_BY_ID[lineId];
  if (!def) return { ok: false, reason: '未知线路' };
  if (!starLineUnlocked(lineId)) return { ok: false, reason: starLineLockReason(lineId) };
  const st = starState();
  const line = st.lines[lineId];
  if (line.lv >= MAX_LINE_LEVEL) return { ok: false, reason: '线路已满级' };
  const cost = lineUpgradeCost(line.lv);
  if (line.points < cost) return { ok: false, reason: `进度点不足（需 ${fmt(cost)}，当前 ${fmt(line.points)}）` };
  line.points -= cost;
  line.lv += 1;
  save(S);
  dirty.expedition = true;
  toast(`🛰 ${def.name}线升至 Lv.${line.lv}`);
  return { ok: true, lv: line.lv };
}

/**
 * 帧推进：扣 CPS → 产线路进度。
 * CPS 不足时全部星际线程停产（断供），余额归零；补足后自动恢复。
 * @returns {boolean} 是否有生产或断供状态变化（供 UI 置脏）
 */
export function tickStarThreads(dt) {
  const st = starState();
  const drain = starDrainPerSec();
  if (drain <= 0) {
    if (st.supplyCut) { st.supplyCut = false; return true; }
    return false;
  }
  const need = drain * dt;
  if ((S.starCps || 0) < need) {
    S.starCps = 0;
    if (!st.supplyCut) {
      st.supplyCut = true;
      toast('⚠️ 星际燃料断供：全部星际线程停产');
      log('星际燃料断供：全部星际线程停产，CPS 补足后自动恢复', 'bad');
      return true;
    }
    return false;
  }
  S.starCps -= need;
  st.supplyCut = false;
  for (const { def, t } of ownedStarThreads()) {
    if (!t.active) continue;
    const lineId = starThreadLine(def, t);
    const line = lineId ? st.lines[lineId] : null;
    if (!line) continue;
    line.points += starThreadEffectiveOutput(def, t) * dt;
  }
  return true;
}
