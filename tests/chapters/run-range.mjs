// 分章节真实试玩测试体系 · 入口（v4.2.6 反馈②，方案文档步骤 3）
//
// 职责：顺序执行「第 M 章 → 第 N 章」的逐章推演（每章 = 一次晋升周期），
//   章间不重启浏览器（省 boot 开销），把每章晋升结算后的跨局资产快照作为下一章输入种子；
//   逐章跑真实浏览器 + 自动玩家（只走产品真实入口），按「主子资源健康度」判定：
//     每章 EP 及 EP 直接转化的子资源（RP / PT / DM / FP）不溢出、不不足，
//     产出的子资源至少能推动该章子玩法。见 resource-health.mjs。
//   v5.2.2：原「必须在 N 游戏天内推进到下一章 + 章内再晋升一次」是节奏竞速口径，
//     与用户定义的 CH 定位不符，已降级为诊断项（diagnostics），不再决定 PASS/FAIL；
//     指定 --day-end 的段落采样也写正式报告，不再只落 checkpoint 后判 SEGMENT。
//
// 用法（按用户测试纪律：默认不跑；数值测试跑目标章；全量测试跑 1~18）：
//   node tests/chapters/run-range.mjs --from 1 --to 3      # 试跑前三章（校准）
//   node tests/chapters/run-range.mjs --from 5 --to 5      # 单章数值测试
//   node tests/chapters/run-range.mjs --from 1 --to 18     # 全量（所有章节真实试玩）
//   node tests/chapters/run-range.mjs --from 3 --to 3 --resume  # v4.2.9 反馈①：章间断点点续跑——
//     读 tests/chapters/reports/ch{N-1}-report.json 的 actual 终态快照作为本章输入种子
//     （= 上一章真实晋升结算输出），中途挂掉/改代码后不必从第 1 章重爬。
//     前置条件：ch{N-1} 曾完整跑完并落盘报告（每章 ~17 分钟，报告即检查点）。
//   node tests/chapters/run-range.mjs --from 4 --to 4 --day-start 1 --day-end 10    # v4.3.1 反馈①：
//     章内分段——每次只跑 10 模拟天（约 3~5 分钟，agent 不超时），每天落盘完整态 checkpoint；
//   node tests/chapters/run-range.mjs --from 4 --to 4 --day-start 11 --day-end 20 --resume-chapter
//     续跑——从 ch4-seg-checkpoint.json 恢复完整页面态（S 全量 + 玩家游标 + 虚拟时钟），接着第 11 天跑。
//     分段跑完最后一段（day-end >= maxDays 或提前完成晋升）才写正式 ch{N}-report.json。
//
// 章节测试单元语义（方案 §2.1）：
//   输入  = 第 N 章开局的跨局资产快照（种子化：本局资源归零、chapterEnteredAt 重置）
//   过程  = 真实浏览器 + 自动玩家（产品真实入口）从第 N 章开局游玩
//           → 帧系统真实推进到第 N+1 章（cond + minDays 驻留，测试不代写推进）
//           → 继续游玩直至章内 canPrestige → 真实 doPrestige
//   输出  = 晋升结算后的跨局快照（= 第 N+1 章开局输入）+ 差值校验报告
//
// 报告：tests/chapters/reports/ch{N}-report.json（gitignore，不进仓库）+ 控制台汇总表。
import { writeFileSync, mkdirSync, readFileSync, existsSync, unlinkSync } from 'node:fs';
import { launchBrowser, prepPage, gotoAndSettle, sleep, TICKS_PER_DAY } from './_boot.mjs';
import { playerInit } from './_player.mjs';
import { subPlayerInit } from './_subplayer.mjs'; // v5.2.7：六玩法子玩家（与主玩家同帧推进）
import { snapshotFromState, seedFromSnapshot, compareBudget } from './_snapshot.mjs';
import { BUDGET, MAIN_CHAPTERS } from './budget.mjs';
import { buildMetrics } from './_metrics.mjs'; // v4.4.0：真实天数 / 可玩性 / 故事线报告口径
import { evaluateResourceHealth, healthSummary } from './resource-health.mjs'; // v5.2.2：CH 判定真源
import { CHAPTERS } from '../../src/data/chapters.js'; // v4.3.6：目标章 minDays 单一真源（防 _player 内联漂移）
import { rhythmOf } from '../../src/data/chapterRhythm.js'; // v5.2.7：本章 featured 玩法（子玩家优先级同源）

// ---- CLI 参数 ----
const args = process.argv.slice(2);
const argOf = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? Number(args[i + 1]) : def;
};
const hasFlag = (name) => args.includes(name);
const FROM = argOf('--from', 1);
const TO = argOf('--to', FROM);
const RESUME = hasFlag('--resume'); // v4.2.9 反馈①：章间断点点续跑（输入 = 上一章报告快照）
// v4.3.1 反馈①：章内分段——单次调用只跑 [DAY_START, DAY_END]，段间落盘完整态 checkpoint。
const DAY_START = argOf('--day-start', 1);
const DAY_END = argOf('--day-end', 0); // 0 = 跑到预算 maxDays（不分段，旧行为）
const RESUME_CHAPTER = hasFlag('--resume-chapter'); // 从 checkpoint 恢复完整态接着跑
const SEG_PER = argOf('--seg-per', 0); // 每段天数（0 = 每天落盘；配合 --resume-chapter 用）

const fx = (n, d = 2) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: d });
const fmtN = n => !Number.isFinite(n) ? String(n)
  : Math.abs(n) >= 1e6 ? n.toExponential(2) : String(Math.round(n * 100) / 100);

/** 页面快照 + 章节终态读取（一次 evaluate 拿全，减少往返）。 */
async function readChapterState(page) {
  return page.evaluate(() => {
    const S = window.S, q = window.__qa;
    const snap = {};
    // Node 侧 SNAPSHOT_KEYS 经 playerInit 时写入 window.__playerCfg 不合适；
    // 这里直接内联全集（与 _snapshot.mjs SNAPSHOT_KEYS 同步，由 v426 单测锁死一致性）。
    //   含 v4.4.0 诊断扩展（职守/经济窒息取证）与 v5.2.11 星图三键（链式为 ch12 星线职守供数）。
    //   注意：下方数组由 v426 正则按逗号切分逐字比对，注释只能写在数组外，勿 inline。
    const KEYS = ['es','prestigePoints','eternal','achievements','religion','faith','offHistory',
      'allTimeEp','storylinesCompleted','storyline','crossroad','crossroadLockedBy',
      'familyUpgrades','resDiscovered','delve','vs','riftEmber','riftUpgrades',
      'riftLevelTech','_religionHintSeen','relics','abyssGazeUnlocked',
      '_purifierSeen','mirror','_petBuys','memoryShards','depthNodes',
      'ppProtocol','prestige','chapter','chapterEnteredAt','expeditions','expeditionsDone',
      'milesDone','projectsDone','totalBuys','totalClicks',
      'upgrades','tech','policies','cultists','wageState','ep',
      'colonies','galaxyDone','starCps','starchart'];
    for (const k of KEYS) {
      if (S[k] === undefined) continue;
      const v = S[k];
      snap[k] = (v && typeof v === 'object') ? JSON.parse(JSON.stringify(v)) : v;
    }
    return { snap, runEarned: S.runEarned || 0, need: q.prestigeNeed(), canPrestige: !!q.canPrestige() };
  });
}

// ---- v4.3.1 反馈①：章内分段 checkpoint（完整可续跑态）----
// 与 readChapterState（只取跨局快照）不同——章内续跑要恢复本局全部进度（ep/upgrades/tech/cultists…
// 以及自动玩家游标与虚拟时钟），否则「从第 N 天接续」等于从头再来。
// 这些字段是测试基础设施记录「已真实发生的推演状态」，不是伪造玩家进度（自动玩家仍只走产品入口）。
const CHECKPOINT_PATH = n => `tests/chapters/reports/ch${n}-seg-checkpoint.json`;
const PLAYER_CURSORS = ['__tickCount', '__lastPrestigeTick', '__orchIdx', '__scheduleEdits',
  '__resFocusIdx', '__lastResLayers', '__lastResPhase', '__vt', '__simT'];
async function captureFullState(page, n, day, daily, advanced, advancedDay, prestigesAtEntry) {
  const payload = await page.evaluate(({ cursors }) => {
    const S = window.S;
    const cursorsOut = {};
    for (const k of cursors) if (window[k] !== undefined) cursorsOut[k] = window[k];
    return {
      save: JSON.parse(JSON.stringify(S)), // 完整存档态（含本局 ep/rp/upgrades/tech/cultists + 跨局）
      cursors: cursorsOut,
      stats: JSON.parse(JSON.stringify(window.__stats || {})),
      playerCfg: JSON.parse(JSON.stringify(window.__playerCfg || {})),
    };
  }, { cursors: PLAYER_CURSORS });
  return { chapter: n, day, daily, advanced, advancedDay, prestigesAtEntry, ...payload,
    savedAt: new Date().toISOString() };
}
function writeCheckpoint(cp) {
  mkdirSync('tests/chapters/reports', { recursive: true });
  writeFileSync(CHECKPOINT_PATH(cp.chapter), JSON.stringify(cp, null, 2));
}
function readCheckpoint(n) {
  const p = CHECKPOINT_PATH(n);
  if (!existsSync(p)) return null;
  try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return null; }
}

/**
 * 单章执行：第 N 章开局 → 第 N+1 章条件达成并真实推进 → 章内完成晋升 → 快照。
 * 返回逐日曲线（供超时诊断与报告）。v4.3.1：支持 [dayStart, dayEnd] 分段 + 每天落盘 checkpoint。
 */
async function runChapter(page, { n, maxDays, dayStart = 1, dayEnd = 0, checkpoint = null, segPer = 0 }) {
  const daily = checkpoint ? checkpoint.daily.slice() : [];
  let advanced = checkpoint ? !!checkpoint.advanced : false;
  let advancedDay = checkpoint ? checkpoint.advancedDay : null;
  let prestigesAtEntry = checkpoint ? checkpoint.prestigesAtEntry : null;
  // v5.2.12（12-14 全链路链式实锤）：链式输入必须取「进章当日」的存档，而不是宽限窗末的存档。
  //   旧实现把「推进后 45 天观察窗」的终态当作上一章输出 → 下一章的职守在这 45 天里已经被
  //   玩过一半（tasks.done 里带着下一章的已完成标记，delta 类职守的基线又被重置），
  //   于是 ch6/ch8/ch9 出现「只亮 4 项却推进」「进章 25 天就推完」的假象，
  //   更深的问题是一路窜到 19 章（ch11 的 12→19）直接断链。
  let entrySaved = checkpoint ? checkpoint.entrySaved || null : null;
  const endDay = (dayEnd > 0 ? Math.min(dayEnd, maxDays) : maxDays);
  for (let d = dayStart; d <= endDay; d++) {
    // v4.5.2 离线口径：真人每天 8h 在线 + 16h 离线（离线效率 40%、封顶 10h）。
    //   这里每 48 游戏天（=8h 在线）后追一次 10h 离线结算，走产品 applyOffline 真入口。
    if (d % 48 === 0) {
      await page.evaluate(() => {
        const S = window.S, q = window.__qa;
        S.lastSeen = Date.now() - 10 * 3600 * 1000;
        try { q.applyOffline(); } catch (e) { /* 未解锁离线科技时收益为 0 */ }
      });
    }
    // v5.2.7：子玩家（_subplayer.mjs）随主玩家一起跑——六个玩法的按钮由它逐项推动。
    //   否则「子资源健康」判定永远在看一个没人玩的玩法：ch4/5 的 FP 有产出、零消耗、
    //   spent/gain=0，被误判成「产出过多」，其实是自动玩家从不打开宗教面板。
    //   SUB=0 可关闭（只想看纯主玩家节奏时用）。
    if (process.env.SUB !== '0') {
      // v5.2.7：把本章 featured 玩法传给子玩家——真人会优先玩本章的主角玩法，
      //   而不是按固定顺序把六玩法平均点一遍（ch4 的 featured 是星际，旧顺序却先花深渊/宗教）。
      const feat = (rhythmOf(n) || {}).featured || null;
      await page.evaluate(subPlayerInit, { maxPerTick: 2, featured: feat });
    }
    // 逐 tick 推进：主玩家 1 tick + 子玩家（内部 %6 节流），决策频率与 __runBatch(60) 逐字一致。
    const snap = await page.evaluate(({ ticks }) => {
      let last = null;
      for (let i = 0; i < ticks; i++) {
        // v5.2.7（用户 12-12「自动玩家要像真人」）：主玩家先跑（它要保证产能与章节推进），
        //   子玩法紧随其后——主玩家已按 subReserveRatio 留出 20% 上限的预算，子玩法拿这笔钱
        //   推进本章 featured 玩法，而不是像旧版那样永远差一点钱（ch4 实测 expeditionsDone=0）。
        last = window.__runBatch(1);
        if (window.__subTick) window.__subTick();
      }
      return last;
    }, { ticks: TICKS_PER_DAY });
    snap.day = d;
    daily.push({ day: d, ep: snap.ep, cps: snap.cps, chapter: snap.chapter,
      prestige: snap.prestige, es: snap.es, rp: snap.rp, projectsDone: snap.projectsDone,
      cap: snap.cap, upgrades: snap.upgrades || [], runEarned: snap.runEarned || 0, allTimeEp: snap.allTimeEp || 0, chEp: snap.chEp || 0, ovf: snap.ovf || 0, need: snap.need || 0, progress: snap.need ? +(((snap.runEarned || 0) / snap.need)).toFixed(4) : 0,
      buys: snap.totalBuys, errors: snap.stats.errors.length,
      // v5.2.2：子资源健康度采样（余额 / 上限 / 累计消耗 / 子玩法计数）。
      res: snap.res || {}, resCap: snap.resCap || {}, spent: snap.spent || {},
      gain: snap.gain || {}, discovered: snap.discovered || {}, subPlay: snap.subPlay || {},
      prestigeEsGain: snap.prestigeEsGain || 0, duties: (snap.content && snap.content.duties) || null,
      // v5.2.9：章节推进自检（职守 5/7 判定 vs 采样进度是否自洽）
      tasksReady: snap.tasksReady, tasksDone: snap.tasksDone, chEpStart: snap.chEpStart }); // v4.2.8：超时路径 final=daily 末项也带 ES 奖励累计（修报告口径丢失）
    // 章节推进检测：S.chapter 真实变为 N+1（帧系统 chapter 系统驱动）
    if (!advanced && parseInt(String(snap.chapter), 10) >= n + 1) {
      advanced = true;
      advancedDay = d;
      prestigesAtEntry = snap.prestige;
      // 进章当日落一份完整存档 → 这是「第 N 章的输出 / 第 N+1 章的开局」链式真值。
      entrySaved = await captureFullState(page, n, d, daily, advanced, advancedDay, prestigesAtEntry);
    }
    // 完成判据：已推进到 N+1 且章内至少完成一次晋升（晋升计数超过进入 N+1 时的值）
    if (advanced && prestigesAtEntry != null && snap.prestige > prestigesAtEntry) {
      return { done: true, daily, advancedDay, daysUsed: d, final: snap, entryState: entrySaved ? entrySaved.save : null };
    }
    // v4.4.7：推进后给 45 天宽限再晋升；超过则按「本章无再晋升」收尾（PASS + 观察标记）。
    //   旧判据一律等到 maxDays 并判 FAIL——ch5 实测有时 160 天都攒不出 need，与被测章节
    //   的节奏结论无关，却让同一份代码重跑时 FAIL/PASS 摇摆。
    if (advanced && advancedDay != null && d >= advancedDay + 45) {
      return { done: true, noReprestige: true, daily, advancedDay, daysUsed: d, final: snap, entryState: entrySaved ? entrySaved.save : null };
    }
    // 「章内晋升完成」兜底：第 N+1 章本身条件含晋升（如第 2 章条件 prestige>=2）时，
    // 推进动作与晋升几乎同时发生——进入 N+1 后需要至少再晋升一次才算「章内晋升」完成。
    // v4.3.1 反馈①：每段末（或每天）落盘完整 checkpoint——挂掉后 --resume-chapter 从此处续跑，不整章重来。
    if (segPer > 0 ? d % segPer === 0 : true) {
      writeCheckpoint(await captureFullState(page, n, d, daily, advanced, advancedDay, prestigesAtEntry));
    }
  }
  // v4.3.4 修复：segPer 模式段末若 day 不在 segPer 整除点上（如 --seg-per 15 跑到 D55），
  //   循环内不落盘 → 段落进度随进程退出丢失，--resume-chapter 回退到上一个整除点重跑。
  //   段落正常结束（segmentEnd）时强制补落盘最终态，保证「段末即续跑点」。
  if (segPer > 0 && dayEnd > 0 && endDay < maxDays) {
    writeCheckpoint(await captureFullState(page, n, endDay, daily, advanced, advancedDay, prestigesAtEntry));
  }
  // v4.6.2：宽限期撞到 maxDays 边界（advancedDay + 45 > endDay）时，「推进后是否再晋升」无法判定——
  //   按 noReprestige 收尾（观察标记，不判 FAIL），避免同一份代码只因预算窗口差 3 天而 FAIL/ PASS 摇摆。
  if (advanced && advancedDay != null && advancedDay + 45 > endDay) {
    return { done: true, noReprestige: true, daily, advancedDay, daysUsed: endDay, final: daily[daily.length - 1] || null,
      entryState: entrySaved ? entrySaved.save : null };
  }
  return { done: false, daily, advancedDay, daysUsed: endDay, final: daily[daily.length - 1] || null,
    segmentEnd: dayEnd > 0 && endDay < maxDays }; // 段落结束（非整章超时）——主流程据此写段报告不判 FAIL
}

// ---- 主流程 ----
console.log(`\n=== 分章节真实试玩：第 ${FROM}~${TO} 章（预算表 v4.2.6） ===`);
const results = [];
const browser = await launchBrowser();
let page = null, errs = [];
try {
  let carry = null; // 上一章晋升结算快照 → 本章输入
  // v4.2.9 反馈①：--resume 断点续跑——从 ch{FROM-1} 报告的 actual 快照恢复链式上下文，
  //   避免中途挂掉后从第 1 章重爬（每章 ~17 分钟 × N 章的浪费）。
  //   actual 即上一章晋升结算后的真实终态（= 本章输入），与链式跑语义完全一致。
  if (RESUME && FROM > 1) {
    const prevReport = `tests/chapters/reports/ch${FROM - 1}-report.json`;
    if (!existsSync(prevReport)) {
      console.error(`✗ --resume 找不到上一章报告：${prevReport}（先跑完 ch${FROM - 1} 再续跑）`);
      process.exit(2);
    }
    const prev = JSON.parse(readFileSync(prevReport, 'utf8'));
    carry = prev.actual && prev.actual.endSnapshot ? prev.actual.endSnapshot : prev.inputSnapshot;
    // 兼容：v4.2.8 及以前的报告只有 inputSnapshot（本章输入），用它近似本章输入即可
    //   ——inputSnapshot 与「上一章输出」在链式跑里同一来源（carry = actual），差异仅为
    //   本章运行期间的跨局资产增量（ES/PP/晋升数），对种子来说宁低勿高（下界语义安全）。
    if (!carry) { console.error(`✗ ${prevReport} 内无 endSnapshot/inputSnapshot 可恢复`); process.exit(2); }
    console.log(`↩ 断点续跑：从 ch${FROM - 1} 报告恢复输入（prestige=${carry.prestige || 0} / es=${carry.es || 0}）`);
  }
  for (let n = FROM; n <= TO; n++) {
    const budget = BUDGET[n];
    // v4.4.0 诊断覆盖：预算 maxDays 是旧 8640-tick 基座的值（等于 144 游戏日/批），
    //   重标定前允许用 MAX_DAYS 跑「自然完成日」探针，不写回预算表。
    const maxDays = Number(process.env.MAX_DAYS || 0) || budget.maxDays;
    if (!budget) { console.log(`  ✗ 第 ${n} 章无预算条目，跳过`); continue; }
    const t0 = Date.now();
    // carry 垫底：链式跑用真实快照；独立跑（无 carry）从预算 carry 起步。
    // 真实快照低于 carry 的键补到 carry（模拟「上一章至少完成保底晋升」），高于则保留真实值。
    const boost = budget.carry || null;
    // v4.3.1 反馈①：章内分段续跑——从 checkpoint 恢复「完整存档态 + 玩家游标 + 虚拟时钟」，
    //   与章间断点点 --resume（只取跨局快照）语义不同：这里要连本局 ep/upgrades/tech 一起恢复。
    let cp = null, seed, vt = 0;
    if (RESUME_CHAPTER) {
      cp = readCheckpoint(n);
      if (!cp) {
        console.error(`✗ --resume-chapter 找不到 ch${n} checkpoint：${CHECKPOINT_PATH(n)}（先跑前一段）`);
        process.exit(2);
      }
      seed = JSON.stringify(cp.save);
      vt = (cp.cursors && cp.cursors.__vt) || 0;
      console.log(`↩ 章内续跑：ch${n} 从第 ${cp.day + 1} 天接续（已完成 ${cp.day} 天，vt=${vt}）`);
    } else {
      // 链式跑章号由真实快照携带；独立跑（无 carry）传 n 从第 N 章开局（防重爬 1~N-1 章）
      seed = carry ? seedFromSnapshot(carry, { boost })
        : seedFromSnapshot(boost || {}, { boost, chapter: n });
    }
    if (page) { await page.close(); page = null; }
    // RNG 种子按章固定：既复现，又让各章用不同抽签（避免全链同一条随机线）。
    const rngSeed = (0x51ED + n * 7919) >>> 0;
    const { page: p, errs: e2 } = await prepPage(browser, { save: seed, vt, seed: rngSeed });
    page = p; errs = errs.concat(e2);
    await gotoAndSettle(page);
    // v4.3.5：rush 章（晋升门槛章：ch7/13/14 冲 prestige 40/130/260）传 rushCfg=true，
    //   自动玩家保持 gap 20 tick（1/3 游戏日）快速晋升——hold 策略的 5 游戏天 gap 会让
    //   130/260 级门槛数学不可达（重建随 unlockedBuildings 跨局保留加快，快节奏攒 need 才能冲线）。
    // v4.3.6：nextMinDays = 第 N+1 章进入门槛的 minDays（产品 chapters.js 单一真源）。
    //   hold gap 必须保证「晋升回拨 1 天后 daysIn 峰值 ≥ minDays」：回拨公式
    //   chapterEnteredAt=now-1d（prestige.js），daysIn 峰值 = gap/60 + 1（v4.4.0 时间基座），
    //   旧固定 300（5 天）下峰值 6 < ch16/17/18 的 minDays 7 → 章节永不推进（ch15~18 全章 120 天
    //   超时卡 chapter=15 的死锁根因）。gap = max(300, minDays·60 + 20) 保证峰值
    //   = minDays + 1.33 天，必然跨线。
    const rush = !!budget.rush;
    const nextGate = (CHAPTERS.find(c => c.id === n + 1) || {});
    const nextMinDays = typeof nextGate.minDays === 'number' ? nextGate.minDays : 3;
    await page.evaluate(playerInit, { prestigeGapTicks: 20, goalChapter: n + 1, maxDays,
      holdPrestigeUntilAdvanced: true, rushCfg: rush, nextMinDays, label: 'ch' + n,
      // v5.2.7：给子玩法留 20% 上限的 EP——真人会把「本章要推进的那件事」的钱单独留出来，
      //   否则主玩家把 EP 压到 5% 底仓，星际/宗教/异兽按钮永远点不动（ch4 实测 expeditionsDone=0）。
      //   ch1/ch2 是新手期，产能基数小、上限也小，预留会直接压死产能（实测 ch2 末 cps 掉到 3、
      //   晋升清空后重建不起来），所以只对第 3 章及以后生效。
      subReserveRatio: (n >= 3 && process.env.SUB !== '0') ? 0.15 : 0,
      skipChapterTick: process.env.SKIP_CH === '1' }); // v4.2.6 校准③：未推进前憋晋升（真人冲章节策略）
    if (cp) {
      // 恢复玩家游标 / 统计器 / 配置——否则续跑后决策节拍重置，预算失真
      await page.evaluate(({ cursors, stats, playerCfg }) => {
        for (const [k, v] of Object.entries(cursors)) window[k] = v;
        window.__stats = stats;
        window.__playerCfg = playerCfg;
      }, { cursors: cp.cursors, stats: cp.stats, playerCfg: cp.playerCfg });
    }
    const inputSnap = await readChapterState(page);
    if (carry && !cp) {
      // v5.2.11：链式章号硬校验——上一章输出快照的 chapter 必须等于本章 n。
      //   旧实现只在 !run.done 时写诊断不判 FAIL，一旦某章卡死，后续章用错误章号继续跑，
      //   整条链路「12 PASS」却全是假链。这里直接 FAIL 并跳过，断点立刻暴露。
      const carryCh = parseInt(String(carry.chapter), 10);
      if (Number.isFinite(carryCh) && carryCh !== n) {
        const reason = `链式章号错位：上章输出 chapter=${carryCh} ≠ 本章 ${n}（上章未推进，链路已断）`;
        console.log(`  ✗ 第 ${n} 章 FAIL — ${reason}`);
        results.push({ n, verdict: 'FAIL', reason, elapsedSec: 0, diagnostics: [reason] });
        continue;
      }
      // 链式输入校验（下界语义）：种子恢复的晋升/ES 不得低于上一章输出（快照失真检测）
      const prIn = inputSnap.snap.prestige || 0, prOut = carry.prestige || 0;
      const esIn = inputSnap.snap.es || 0, esOut = carry.es || 0;
      if (prIn < prOut || esIn < esOut) {
        results.push({ n, verdict: 'FAIL', reason: `链式种子失真：prestige ${prIn}<${prOut} 或 es ${esIn}<${esOut}`, elapsedSec: 0 });
        continue;
      }
    }
    const runDayStart = cp ? cp.day + 1 : DAY_START;
    console.log(`\n--- 第 ${n} 章（预算 maxDays=${maxDays}，段 [D${runDayStart}~D${DAY_END || budget.maxDays}]，输入 prestige=${inputSnap.snap.prestige || 0} / es=${fx(inputSnap.snap.es || 0)}） ---`);
    const run = await runChapter(page, { n, maxDays, dayStart: runDayStart,
      dayEnd: DAY_END, checkpoint: cp, segPer: SEG_PER });
    const elapsedSec = +((Date.now() - t0) / 1000).toFixed(1);
    // v5.2.2：段落采样（--day-end 60）同样写正式报告——CH 判定是这段真实游玩里的
    //   「主子资源不溢出 / 不不足 + 子玩法被推动」，不需要跑满章节推进或章内再晋升。
    //   checkpoint 保留，--resume-chapter 仍可从此处续跑更长的曲线。
    if (run.segmentEnd) {
      const segDay = run.daily[run.daily.length - 1] ? run.daily[run.daily.length - 1].day : runDayStart - 1;
      console.log(`  → 第 ${n} 章 D${runDayStart}~D${segDay} 段落采样完成；按子资源健康度出正式报告（checkpoint 保留）`);
    }
    // 终态快照（晋升结算后）
    const endState = await readChapterState(page);
    // v5.2.12：链式输出取「进章当日」存档（entryState）——宽限窗里的后续游玩不算上一章的输出，
    //   否则下一章开局就带着「已完成的职守标记」，链式节奏全失真（ch6/ch8/ch9 实测）。
    const actual = run.entryState || endState.snap;
    // v4.4.0：页面统计器（含 content 采样）——覆盖/健康度口径的数据源
    const finalStats = await page.evaluate(() =>
      (window.__stats ? JSON.parse(JSON.stringify(window.__stats)) : null));
    // v5.2.2：节奏 / 预算偏差只进诊断，不决定 PASS/FAIL（CH 不是章节竞速测试）。
    const diagnostics = [];
    if (!run.done) diagnostics.push(`未在 ${maxDays} 模拟天内完成「推进到第 ${n + 1} 章 + 章内晋升」（末章 ${run.final ? run.final.chapter : '?'}，晋升 ${run.final ? run.final.prestige : '?'}）`);
    else if (parseInt(String(actual.chapter), 10) < n + 1) {
      diagnostics.push(`章节未真实推进：S.chapter=${actual.chapter} < ${n + 1}`);
    }
    const cmp = compareBudget(budget, carry || zeroInput(), actual,
      { noPrestige: !!run.noReprestige,
        extra: { prestigeEsGain: run.final ? (run.final.prestigeEsGain || 0) : 0 } });
    diagnostics.push(...cmp.deviations);
    const inputSnapshot = inputSnap.snap; // 每章输入快照都落盘（用户口径：比对预期输入 vs 真实输入）
    // 链式一致性：本章输出快照成为下一章输入
    carry = actual;
    // v5.2.2 判定真源：EP 与 EP 直接转化的子资源不溢出 / 不不足，且确实推动了本章子玩法。
    const resourceHealth = evaluateResourceHealth({
      daily: run.daily, stats: finalStats || {}, pageErrors: errs.length,
    });
    const deviations = resourceHealth.issues.slice(); // 报告字段兼容：现在只装健康度问题
    // v5.2.11：节奏失败（未推进/未真实进章）必须参与判定——旧实现只写 diagnostics，
    //   让「跑满预算整章没动」也显示 PASS，是链式假绿的根因。段落采样（--day-end）
    //   本就不要求推进，仍只看健康度。
    const pacingFailed = !run.segmentEnd && (!run.done || parseInt(String(actual.chapter), 10) < n + 1);
    const verdict = (resourceHealth.ok && !pacingFailed) ? 'PASS' : 'FAIL';
    // v4.4.0：体验口径（不参与 PASS/FAIL，只进报告与汇总行）
    // v4.4.7：节奏口径用「推进发生的那一天」——宽限期（无再晋升的 45 天观察窗）不算法定章长。
    const pacingDays = run.advancedDay || run.daysUsed;
    const metrics = buildMetrics({
      chapter: n, daysUsed: pacingDays, advancedDay: run.advancedDay,
      chaptersSeen: (run.daily || []).map(d => d.chapter),
      content: (finalStats && finalStats.content) || {},
      endSnapshot: actual,
      stats: finalStats || {},
      health: {
        buyFails: (finalStats && finalStats.buyFails) || 0,
        flowErrors: (run.final && run.final.flowErrors) || 0,
        sysErrors: (run.final && run.final.sysErrors) || 0,
        panelErrs: (run.final && run.final.panelErrs) || 0,
        pageErrors: errs.length,
      },
    });
    // v4.6.20：健康度不通过时打 WARN（不直接 FAIL，先让人看到）——必须在 metrics 初始化之后
    if (metrics.health && !metrics.health.ok) console.log(`[ch${n}]   ⚠ 健康度：${metrics.health.issues.join(' · ')}`);
    const report = {
      chapter: n, verdict, deviations, diagnostics, resourceHealth,
      inputSnapshot,
      expectedCarry: budget.carry || null,
      expected: { minPrestige: budget.minPrestige, es: budget.es, pp: budget.pp, rp: budget.rp, maxDays },
      actual: { ...cmp.actual, es: actual.es, rp: actual.rp, prestige: actual.prestige, runEarnedAtEnd: endState.runEarned, needAtEnd: endState.need,
        endSnapshot: actual }, // v4.2.9 反馈①：完整终态快照入报告——下一章 --resume 的检查点
      metrics, // v4.4.0：真实天数 / 可玩性 / 故事线 / 本章内容覆盖
      noReprestige: !!run.noReprestige, // 推进后 45 天内没有再晋升（ES/PP 下界已跳过）
      daily: run.daily, advancedDay: run.advancedDay, daysUsed: run.daysUsed,
      stats: finalStats || {}, // v4.4.4：诊断（hires/seals/errors 等），不参与 PASS/FAIL
      pageErrors: errs.slice(), elapsedSec,
    };
    mkdirSync('tests/chapters/reports', { recursive: true });
    writeFileSync(`tests/chapters/reports/ch${n}-report.json`, JSON.stringify(report, null, 2));
    // v5.2.2：段落采样保留 checkpoint 供 --resume-chapter 续跑；整章跑完才清。
    if (!run.segmentEnd && existsSync(CHECKPOINT_PATH(n))) { try { unlinkSync(CHECKPOINT_PATH(n)); } catch { /* 忽略 */ } }
    const reason = (pacingFailed ? `${diagnostics[0] || '未推进'}；` : '') + healthSummary(resourceHealth);
    results.push({ n, verdict, reason, elapsedSec, deviations, diagnostics, resourceHealth });
    console.log(`  ${verdict === 'PASS' ? '✓' : '✗'} 第 ${n} 章 ${verdict} — ${reason}（${elapsedSec}s）`);
    console.log(`      节奏 ${metrics.pacing.gameDays} 游戏天 ≈ ${metrics.pacing.realHours}h · 6h/天→${metrics.pacing.realDays.light6} 现实天 · 8h/天→${metrics.pacing.realDays.heavy8} 现实天 · 24h挂机→${metrics.pacing.realDays.idle} 现实天（${metrics.pacing.pacing}）`
      + ` · 覆盖 ${metrics.coverage.covered.join('/') || '—'}${metrics.coverage.missing.length ? ` · 缺 ${metrics.coverage.missing.join('/')}` : ''}`
      + ` · 故事线 ${metrics.storyline.ok ? 'OK' : 'WARN'}`);
    if (verdict === 'FAIL' && deviations.length > 1) {
      for (const d of deviations.slice(1, 5)) console.log(`      · ${d}`);
    }
  }
} finally {
  if (page) await page.close();
  await browser.close();
}

// ---- 汇总表 ----
console.log(`\n=== 汇总（第 ${FROM}~${TO} 章） ===`);
const fails = results.filter(r => r.verdict === 'FAIL');
for (const r of results) {
  const mark = r.verdict === 'PASS' ? '✓' : r.verdict === 'SEGMENT' ? '→' : '✗';
  console.log(`  ${mark} ch${String(r.n).padStart(2)}  ${r.reason}  [${r.elapsedSec}s]`);
}
console.log(`\n结果：${results.length - fails.length} PASS / ${fails.length} FAIL；报告 tests/chapters/reports/`);
if (errs.length) console.log(`pageerror ${errs.length} 条：${errs.slice(0, 2).join(' | ')}`);
process.exit(fails.length > 0 ? 1 : 0);

// ---- 局部工具 ----
function zeroInput() {
  return { prestige: 0, es: 0, rp: 0, prestigePoints: 0, resDiscovered: {} };
}
