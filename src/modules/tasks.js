// 章节职守 / 隐藏回响（v4.5.0）
// 设计：晋升需要「EP 累计 + 本章职守全清」；章节推进需要「职守全清 + 本章内至少晋升一次」。
// 隐藏回响只提供晋升加成（每个 +15%，最多计 3 个），永不阻塞流程。
import { S } from '../state.js';
import { chapterTasks, prestigeGate, chapterEp } from '../data/tasks.js';
import { addPt, discoverEs, gainRes } from './economy.js';

const NOOP = { cleared: {}, rewarded: {}, done: {} };

function store(s) {
  const st = s || S;
  if (!st) return NOOP;
  if (!st.tasks || typeof st.tasks !== 'object') st.tasks = {};
  if (!st.tasks.cleared || typeof st.tasks.cleared !== 'object') st.tasks.cleared = {};
  if (!st.tasks.rewarded || typeof st.tasks.rewarded !== 'object') st.tasks.rewarded = {};
  if (!st.tasks.done || typeof st.tasks.done !== 'object') st.tasks.done = {};
  return st.tasks;
}

export function chapterId(s = S) {
  return parseInt(String((s && s.chapter) || '1'), 10) || 1;
}

export function tasksFor(chapter) {
  return chapterTasks(chapter);
}
export function basicTasks(chapter) {
  return tasksFor(chapter).filter(t => !t.hidden);
}
export function hiddenTasks(chapter) {
  return tasksFor(chapter).filter(t => t.hidden);
}
// 晋升前置：非隐藏、非终局（capstone）的职守
export function gateTasks(chapter) {
  return basicTasks(chapter).filter(t => !t.capstone);
}

export function taskProgress(t, s = S) {
  if (!t || !s) return 0;
  let v = 0;
  try { v = Number(t.progress && t.progress(s)); } catch { v = 0; }
  if (!Number.isFinite(v)) v = 0;
  return Math.max(0, Math.min(t.goal, Math.floor(v)));
}

// 完成即存档：晋升会清空科技/升级/资源，但「做过一次」不该被回溯掉。
export function taskDone(t, s = S) {
  if (!t || !s) return false;
  const st = store(s);
  const doneCh = st.done[t.chapter];
  if (doneCh && doneCh[t.id]) return true;
  return taskProgress(t, s) >= t.goal;
}

export function gateDone(chapter, s = S) {
  return doneTaskCount(chapter, s) >= tasksNeeded(chapter);
}
// v5.0 反馈②：取消「本章职守 / 隐藏回响」两套口径——本章任务合并计数，
//   完成 ceil(总数 × 5/7) 项即可晋升（7 项 → 5 项），每多完成 1 项叠晋升加成。
export function tasksNeeded(chapter) {
  const total = tasksFor(chapter).length;
  return total > 0 ? Math.min(total, Math.max(1, Math.ceil(total * 5 / 7))) : 0;
}
export function doneTaskCount(chapter, s = S) {
  return tasksFor(chapter).filter(t => taskDone(t, s)).length;
}
export function allBasicDone(chapter, s = S) {
  return basicTasks(chapter).every(t => taskDone(t, s));
}
export function hiddenDoneCount(chapter, s = S) {
  return hiddenTasks(chapter).filter(t => taskDone(t, s)).length;
}

// 超额完成加成：每多完成 1 项 +15%，最多计 3 项（隐藏任务单纯是未揭晓的普通任务）。
export function prestigeEchoBonus(chapter = chapterId(), s = S) {
  const extra = Math.max(0, doneTaskCount(chapter, s) - tasksNeeded(chapter));
  return 0.15 * Math.min(3, extra);
}

// 发放奖励 + 记录本章职守完成（可推进章节）。幂等，可在每帧安全调用。
export function syncTasks(s = S) {
  if (!s) return;
  const st = store(s);
  const ch = chapterId(s);
  // 本章第一次被观察到时记下晋升基准，用于「本章内至少晋升一次」
  if (s._taskChapter !== ch) {
    s._taskChapter = ch;
    s.chapterPrestigeAt = Number(s.prestige) || 0;
    // 本章起点的累计产出，用于「本章内累计产出 X」类职守（晋升重置 runEarned 不影响）
    s.chEpStart = Number(s.allTimeEp) || 0;
    s.chExpStart = Number(s.expeditionsDone) || 0; // v4.6.28：本章远征基线（ch5 职守改章内增量，防 ch4 攒次数直接跳过）
    s.chPrestigeCount = 0; // v4.6.0：每章重置晋升计奖次数
    s.chPpAwarded = 0;     // v4.6.0：每章重置奖励配额已发放量
    s.chEsAwarded = 0;
  }
  if (typeof s.chEpStart !== 'number') s.chEpStart = 0;
  // v4.6.28 review 三：v4.5.0~v4.6.27 中途升级档已持久化 _taskChapter，不会命中章切换基线块——
  //   兜底必须与章切换语义一致（当前终身值即本章起点），写 0 会让 ch5_body/ch5_exp 按终身远征数即刻完成
  if (typeof s.chExpStart !== 'number') s.chExpStart = Number(s.expeditionsDone) || 0;
  if (typeof s.chapterPrestigeAt !== 'number') s.chapterPrestigeAt = Number(s.prestige) || 0;

  for (const t of tasksFor(ch)) {
    if (taskProgress(t, s) >= t.goal) {
      if (!st.done[ch]) st.done[ch] = {};
      st.done[ch][t.id] = true;
    }
    if (!taskDone(t, s)) continue;
    if (t.reward && !st.rewarded[t.id]) {
      st.rewarded[t.id] = true;
      grantReward(t.reward, s);
    }
  }
  // 超额完成加成写回 S，供 economy.prestigeGain 读取（每多完成 1 项 +15%，最多 3 项）
  s._echoBonus = prestigeEchoBonus(ch, s);
  if (gateDone(ch, s)) st.cleared[ch] = true;
}

function grantReward(r, s = S) {
  if (!r || !s) return;
  if (r.kind === 'pt') addPt(r.amount || 0);
  else if (r.kind === 'es') {
    s.es = (s.es || 0) + (r.amount || 0);
    gainRes('es', r.amount || 0);
    discoverEs();
  } else if (r.kind === 'pp') {
    s.prestigePoints = Math.max(0, Math.round((Number(s.prestigePoints) || 0) + (r.amount || 0)));
  }
}

// 晋升前置：本章职守已清（一次性，跨晋升保持——拿到就拿到）
export function prestigeTasksReady(s = S) {
  if (!s) return true;
  syncTasks(s);
  const ch = chapterId(s);
  return !!store(s).cleared[ch] || gateDone(ch, s);
}

// 章节推进前置：职守全清 + 本章内至少晋升一次
export function chapterTasksReady(s = S) {
  if (!s) return true;
  syncTasks(s);
  const ch = chapterId(s);
  if (!store(s).cleared[ch] && !gateDone(ch, s)) return false;
  // v4.6.17：终章（18）没有下一章，晋升不再是「可以开下一章」的凭证；继续要求一次章内晋升
  //   会让终章永久卡死（高转生下 prestigeNeed 已超过 EP 存储上限，canPrestige 恒 false）。
  //   终章的节奏由本章累计产出职守控制。
  if (ch >= 18) return true;
  return (Number(s.prestige) || 0) > (Number(s.chapterPrestigeAt) || 0);
}

// 开发/测试用：直接标记某章职守已清（不写 S.chapter，不动资源）
export function markChapterTasksCleared(s, chapter) {
  if (!s) return;
  if (!s.tasks || typeof s.tasks !== 'object') s.tasks = { cleared: {}, rewarded: {} };
  if (!s.tasks.cleared) s.tasks.cleared = {};
  s.tasks.cleared[parseInt(String(chapter), 10)] = true;
}

// v4.6.0：经济准入——本章累计产出达到门槛，晋升模块才出现（门槛不外显）。
export function prestigeGateOpen(s = S) {
  if (!s) return true;
  const g = prestigeGate(chapterId(s));
  if (!g) return true;
  return chapterEp(s) >= g;
}
