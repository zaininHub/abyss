// 章节职守 / 隐藏回响（v4.5.0）
// 设计：晋升需要「EP 累计 + 本章职守全清」；章节在满足职守/引导链条件后，由玩家点击晋升推进。
// 隐藏回响只提供晋升加成（每个 +15%，最多计 3 个），永不阻塞流程。
import { S } from '../state.js';
import { chapterTasks, prestigeGate, chapterEp } from '../data/tasks.js';
import { addPt, addDm, addEp, addRp, discoverEs, gainRes } from './economy.js';
import { faithCap } from '../data/religions.js';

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
  if (!taskUnlocked(t, s)) return 0;
  let v = 0;
  try { v = Number(t.progress && t.progress(s)); } catch { v = 0; }
  if (!Number.isFinite(v)) v = 0;
  return Math.max(0, Math.min(t.goal, Math.floor(v)));
}

// 引导链顺序：requires 里的任务全部完成后才解锁（UI 未解锁显示「???」）。
export function taskUnlocked(t, s = S, seen) {
  if (!t || !Array.isArray(t.requires) || t.requires.length === 0) return true;
  const guard = seen || new Set();
  if (guard.has(t.id)) return true;
  guard.add(t.id);
  const pool = tasksFor(t.chapter);
  return t.requires.every(id => {
    const prev = pool.find(x => x.id === id);
    return !prev || taskDone(prev, s, guard);
  });
}

// 完成即存档：晋升会清空科技/升级/资源，但「做过一次」不该被回溯掉。
export function taskDone(t, s = S, seen) {
  if (!t || !s) return false;
  const st = store(s);
  const doneCh = st.done[t.chapter];
  if (doneCh && doneCh[t.id]) return true;
  if (!taskUnlocked(t, s, seen)) return false;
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
export function guideTasks(chapter) {
  return tasksFor(chapter).filter(t => t.kind === 'guide');
}
/** 引导链是否全部完成（章节推进的硬条件之一）。 */
export function guideDone(chapter, s = S) {
  const list = guideTasks(chapter);
  return list.length === 0 || list.every(t => taskDone(t, s));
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
  // 本章第一次被观察到时记下晋升基准（兼容旧档字段；章节推进现由点击晋升触发）
  if (s._taskChapter !== ch) {
    s._taskChapter = ch;
    s.chapterPrestigeAt = Number(s.prestige) || 0;
    // 本章起点的累计产出，用于「本章内累计产出 X」类职守（晋升重置 runEarned 不影响）
    s.chEpStart = Number(s.allTimeEp) || 0;
    s.chExpStart = Number(s.expeditionsDone) || 0; // v4.6.28：本章远征基线（ch5 职守改章内增量，防 ch4 攒次数直接跳过）
    s.chPrestigeCount = 0; // v4.6.0：每章重置晋升计奖次数
    s.chPpAwarded = 0;     // v4.6.0：每章重置奖励配额已发放量
    s.chEsAwarded = 0;
    // 5.3：本章起点计数器快照，供「本章 N 次」类日常/引导任务取增量。
    s._chTaskBase = {
      expeditionsDone: Number(s.expeditionsDone) || 0,
      jumpUses: Number(s.jumpUses) || 0,
      petFeed: Number((s._petActs && s._petActs.feed) || 0),
      petCare: Number((s._petActs && s._petActs.care) || 0),
      // v5.2.10（12-13 ch6）：宗教章「本章首次赞颂 / 超验」需要章内增量口径——
      //   devotion / transcend 都是跨周期资产，绝对值和会带上之前章节的进度（ch6 开头就完成）。
      devotion: Number(s.devotion) || 0,
      transcend: Number(s.transcend) || 0,
      // v5.2.12（12-14 ch9 链式实锤）：圣所等级是跨章绝对量——上一章把它练到 8/12 级后，
      //   下一章的「圣所八级 / 十二级」进章即达成，5/7 门槛被白送 → ch9 进章 25 天就推完。
      //   按「改职守、不动门控」改成章内增量（本章再升几级），节奏回到真实投入。
      temple: Number((s.religion && s.religion.temple) || 0),
      // v5.2.13（12-14 第 6 轮链式 · ch11 慢 118 天）：深潜层数也是跨章绝对量——深度 10 层
      //   在链式里要跑到 D480+（每层 levelNeed 递增、VS 供给受限），而本章产出闸 D276 就清了，
      //   整章被一条跨章绝对量钉死。ch11 的深度项改成「本章再下潜 2 层」（delta 口径）后
      //   需要本章起点基线，与 temple 同寿命（晋升帧采样、换章重置）。
      delveDepth: Number((s.delve && s.delve.depth) || 0),
    };
  }
  if (!s._chTaskBase || typeof s._chTaskBase !== 'object') {
    s._chTaskBase = {
      expeditionsDone: Number(s.expeditionsDone) || 0,
      jumpUses: Number(s.jumpUses) || 0,
      petFeed: Number((s._petActs && s._petActs.feed) || 0),
      petCare: Number((s._petActs && s._petActs.care) || 0),
      // v5.2.10（12-13 ch6）：宗教章「本章首次赞颂 / 超验」需要章内增量口径——
      //   devotion / transcend 都是跨周期资产，绝对值和会带上之前章节的进度（ch6 开头就完成）。
      devotion: Number(s.devotion) || 0,
      transcend: Number(s.transcend) || 0,
      temple: Number((s.religion && s.religion.temple) || 0),
      delveDepth: Number((s.delve && s.delve.depth) || 0), // v5.2.13：ch11 章内下潜增量基线（见上块注释）
    };
  }
  if (typeof s.chEpStart !== 'number') s.chEpStart = 0;
  // v4.6.28 review 三：v4.5.0~v4.6.27 中途升级档已持久化 _taskChapter，不会命中章切换基线块——
  //   兜底必须与章切换语义一致（当前终身值即本章起点），写 0 会让 ch5_body/ch5_exp 按终身远征数即刻完成
  if (typeof s.chExpStart !== 'number') s.chExpStart = Number(s.expeditionsDone) || 0;
  if (typeof s.chapterPrestigeAt !== 'number') s.chapterPrestigeAt = Number(s.prestige) || 0;

  for (const t of tasksFor(ch)) {
    if (!taskUnlocked(t, s)) continue;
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
  // 5.3：只发本章玩法主资源或 EP/RP（旧档任务仍用 kind 字段）。
  if (r.res) {
    const n = Number(r.amount) || 0;
    if (n <= 0) return;
    if (r.res === 'ep') addEp(n, s);
    else if (r.res === 'rp') addRp(n, s);
    else if (r.res === 'pt') addPt(n, s);
    else if (r.res === 'dm') addDm(n, s);
    else if (r.res === 'faith') {
      const before = Number(s.faith) || 0;
      s.faith = Math.min(faithCap(s), before + n);
      gainRes('faith', Math.max(0, s.faith - before), s);
    } else if (r.res === 'starCps') {
      s.starCps = (Number(s.starCps) || 0) + n;
      gainRes('starCps', n, s);
    } else if (r.res === 'merit') {
      if (!s.mirror) s.mirror = { merit: 0, meritTotal: 0, techs: {}, seen: {}, allSeen: false };
      s.mirror.merit = (Number(s.mirror.merit) || 0) + n;
      s.mirror.meritTotal = (Number(s.mirror.meritTotal) || 0) + n; // v5.2.0：累计口径同步
      gainRes('merit', n, s);
    } else if (r.res === 'vs') {
      s.vs = (Number(s.vs) || 0) + n;
      gainRes('vs', n, s);
    }
    return;
  }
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

// 章节推进前置：世界指标（由 data/chapters.js 的 cond 判定）+ 引导链完成 + 5/7 项。
//   5.3：不再要求「本章内至少晋升一次」（§3.9 规则 4）。
export function chapterTasksReady(s = S) {
  if (!s) return true;
  syncTasks(s);
  const ch = chapterId(s);
  if (!store(s).cleared[ch] && !gateDone(ch, s)) return false;
  return guideDone(ch, s);
}

// 开发/测试用：直接标记某章职守已清（不写 S.chapter，不动资源）。
//   引导链一并标记完成，保证「已清」与 chapterTasksReady 的新口径一致。
export function markChapterTasksCleared(s, chapter) {
  if (!s) return;
  if (!s.tasks || typeof s.tasks !== 'object') s.tasks = { cleared: {}, rewarded: {}, done: {} };
  if (!s.tasks.cleared) s.tasks.cleared = {};
  if (!s.tasks.done) s.tasks.done = {};
  const ch = parseInt(String(chapter), 10);
  s.tasks.cleared[ch] = true;
  if (!s.tasks.done[ch]) s.tasks.done[ch] = {};
  for (const t of tasksFor(ch)) {
    if (t.kind === 'guide') s.tasks.done[ch][t.id] = true;
  }
}

// v4.6.0：经济准入——本章累计产出达到门槛，晋升模块才出现（门槛不外显）。
export function prestigeGateOpen(s = S) {
  if (!s) return true;
  const g = prestigeGate(chapterId(s));
  if (!g) return true;
  return chapterEp(s) >= g;
}
