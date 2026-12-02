// v3.15.0：宗教编年史——斋志 · 残页 / 战线 · 第一纪 / 封存-同步环 / 组织与誓约迁移 / 斋志 feed。
// 提案 §七 3.15「斋志与战线」的编排层：纯状态机与数值都在 data/faithCampaigns.js（零副作用），
// 本模块只做状态落账、资源结算、tick 推进与 feed 通知。
//
// 时间口径（拍板 27）：节拍钟只累计在线游戏天——挂在 tickReligion 的 S.paused early-return
// 之后、主循环 dt 钳 10s（gameLoop）天然排除后台挂起；不用 Date.now() 差值，不入
// ABSOLUTE_CLOCK_PATHS（弹框暂停停循环，本就不再累计）。
// 转生口径（拍板 21）：编年史整体挂在 S.religion.chron（CROSS_RUN_KEYS 保留 religion）——
// 故事线进度跨转生保留；FP 本身跨转生保留是现状（'faith' 同在 CROSS_RUN_KEYS），
// 3.16 数值期如改「宗教局内资源本局制」只动资源键，不动本表。
import { S, save } from '../state.js';
import { dirty } from '../core/runtime.js';
import { fmt, spendRes, buyRes, gainRes, faithTechMult, researchMult, echoLv } from './economy.js';
import { policyMult } from '../data/policies.js';
import { leaderGlobalMult } from './threadBinding.js';
import { chapterNumOf } from '../core/chapterGates.js';
import { SEC_PER_DAY } from '../core/time.js';
import { religionUnlocked, branchOf, templeFaithPerSec, secretSanctumLv } from '../data/religions.js';
import {
  RELIC_FP_GATE, SYNC_COST, BEAT_GAPS, beatGapAt, chainComplete,
  FAITH_LINES, FAITH_ORGS, initChronLine, eraSealNeeded, resolveSync, migratePlan,
} from '../data/faithCampaigns.js';

// 通知注入：religions.js 在模块加载时把自己的 rlog/toastFn 接进来（避免反向 import 成环）。
let notifyFn = null;
export function setChronNotify(fn) { notifyFn = fn; }
function notify(msg, cls, toastText) { if (notifyFn) notifyFn(msg, cls, toastText); }

export { RELIC_FP_GATE, SYNC_COST, BEAT_GAPS, beatGapAt, FAITH_LINES, FAITH_ORGS };

// ===== 状态 ensuring（幂等；旧档零迁移——S.religion 已存在，chron 缺了就地补默认）=====
export function ensureChron() {
  if (!S.religion) S.religion = {};
  const r = S.religion;
  if (!r.chron) {
    r.chron = { gateMet: false, migrated: false, oath: { history: [] }, feed: [], lines: {} };
  }
  const chron = r.chron;
  if (!chron.oath) chron.oath = { history: [] };
  if (!chron.feed) chron.feed = [];
  if (!chron.lines) chron.lines = {};
  const ch = chapterNumOf(S);
  for (const def of FAITH_LINES) {
    if (!chron.lines[def.id]) {
      // ready 线按章节快进初始化（§2.4：老档已过本纪末章 → 已同步·可回看，不补课不补偿）；
      // 占位线（ready:false，内容 3.16 上）固定 locked——只为组织迁移提供落点。
      chron.lines[def.id] = def.ready && def.era
        ? initChronLine(ch, def.era.steps)
        : { days: 0, pages: 0, nextAt: 0, era: 'locked', steps: {}, lastCh: ch };
    }
  }
  return chron;
}

// ===== 老档迁移（§1.5 / §2.4）：旧分支 → 组织槽 + 誓约首问；只做一次，幂等 =====
export function migrateLegacyBranch() {
  if (!religionUnlocked()) return;
  const chron = ensureChron();
  if (chron.migrated) return;
  const branch = branchOf();
  if (branch) {
    const plan = migratePlan(branch);
    if (plan) {
      if (plan.org && plan.line) {
        chron.lines[plan.line] = chron.lines[plan.line] || {};
        chron.lines[plan.line].org = plan.org;
        const org = FAITH_ORGS[plan.org];
        chronFeed(`旧分支已记入战线组织：${org ? `${org.icon} ${org.name}` : plan.org}（${org ? org.dir : ''}）——组织身份跨封存保留`, '组织');
      }
      if (plan.oath) {
        chron.oath.history.push({ q: '首问', a: plan.oath, at: Date.now() });
        chronFeed(`誓约首问已记入斋志：「${plan.oath}」——誓约=跨越战线的信仰立场，组织=本战线的做事方式`, '誓约');
      }
    }
  }
  chron.migrated = true;
  save(S);
}

// ===== 斋志 feed（§2.3：数组全量持久化 + 渲染最近 30 条 + 折叠更早）=====
export function chronFeed(txt, tag) {
  const chron = ensureChron();
  chron.feed.push({ t: Date.now(), txt, tag: tag || '' });
  dirty.religion = true; // feed 变化必须立刻重渲面板，否则条目要等下一次交互才出现
}

// ===== FP 产出门（§2.5 门槛一）=====
// 有效 FP 产率 = 圣所产出 × tick 同款乘区（不含线程 boost 与满仓停——潜在产率，口径稳定可测）。
// 圣所关闭时为 0（关圣所就别引战线，符合「产出没起来就不引」）。产出门带闩：once met 永久显形，
// 防止临时关闭圣所/换政策时残页链闪烁隐藏。
export function relicGateRate() {
  if (!religionUnlocked()) return 0;
  if (S.religion && S.religion.templeOff) return 0;
  // 与 tickReligion 产出乘区同源（不含线程 boost 与满仓停——潜在产率，口径稳定可测）。
  let mult = faithTechMult() * (1 + 0.5 * (echoLv('echo_faith') || 0)) * policyMult('faith'); // 回响·信仰共鸣 + 神启之光 + 信仰政策
  mult *= (1 + 0.10 * secretSanctumLv('star_hall'));
  mult *= researchMult('faith');
  mult *= leaderGlobalMult();
  if (S.storyline === 'line_faith') mult *= 2;
  return templeFaithPerSec() * mult;
}

// ===== tick 推进（由 tickReligion 在 S.paused early-return 之后调用）=====
export function stepChronicle(dt) {
  if (!religionUnlocked()) return;
  const chron = ensureChron();
  const ch = chapterNumOf(S);
  // 门槛一 · FP 产出门（带闩）
  if (!chron.gateMet && relicGateRate() >= RELIC_FP_GATE) {
    chron.gateMet = true;
    chronFeed('斋志有缺页——「书架上积灰的老书」隐约显形（残页链开启）。', '斋志');
    notify('[宗教] 斋志 · 残页链开启：FP 产速已过门槛', 'good', '📖 斋志有缺页——残页开始显形');
  }
  if (!chron.gateMet) return;
  for (const def of FAITH_LINES) {
    const line = chron.lines[def.id];
    if (!def.ready || !line || line.era !== 'active') continue; // 封存/已同步/占位线：节拍钟停走（封存只锁新拍）
    // 门槛二 · 节拍门：在线游戏天累计（1 天 = SEC_PER_DAY 秒）
    if (!chainComplete(line)) line.days += dt / SEC_PER_DAY;
    // 新页现世播报（每页一次：line.ann 记录已播报到的页序）
    const relics = def.relics || [];
    if (line.pages > 0 && line.pages < relics.length && (line.ann || 0) < line.pages
      && line.days >= (line.nextAt || 0)) {
      line.ann = line.pages;
      chronFeed(`残页现世：「${relics[line.pages].title}」——斋志可寻访。`, '斋志');
      notify(`[宗教] 斋志 · 残页现世：「${relics[line.pages].title}」`, 'good', `📖 残页现世：「${relics[line.pages].title}」`);
    }
    // 封存-同步环（§2.2）：进新章且本纪有未拾取拍 → 封存。不要求残页补全——
    // 未寻访完就跑图的玩家同样封存（残页本身是常驻内容，synced 态仍可寻访）。
    if (line.era === 'active' && ch !== line.lastCh) {
      const prevCh = line.lastCh;
      line.lastCh = ch;
      if (eraSealNeeded(line, prevCh, ch, def.era.steps)) {
        line.era = 'sealed';
        chronFeed('进入新章——「第一纪」未拾取的拍被封存。已获进度保留；付 FP 可一键同步（补发剧情与奖励）。', '封存');
        notify('[宗教] 战线 · 第一纪已封存（可付 FP 同步回看）', 'warn', '⚔️ 战线拍被封存——可在宗教面板同步');
      }
    }
  }
}

// ===== 玩家动作：寻访残页 / 推进战线 / 一键同步 =====
export function buyRelicPage(lineId, idx) {
  if (!religionUnlocked()) return { ok: false, reason: '未解锁' };
  const def = FAITH_LINES.find(l => l.id === lineId);
  if (!def || !def.ready) return { ok: false, reason: '该战线尚未开放' };
  const chron = ensureChron();
  if (!chron.gateMet) return { ok: false, reason: '残页尚未显形——FP 产速未达门槛' };
  const line = chron.lines[lineId];
  if (line.era === 'sealed') return { ok: false, reason: '战线已封存——先同步再寻访' };
  const relic = (def.relics || [])[idx];
  if (!relic) return { ok: false, reason: '未知残页' };
  if (idx !== (line.pages || 0)) return { ok: false, reason: '请按顺序寻访残页' };
  if (idx > 0 && line.days < (line.nextAt || 0)) {
    return { ok: false, reason: `下一页需再等 ${Math.ceil((line.nextAt || 0) - line.days)} 游戏天（在线节拍，攒资源快不了）` };
  }
  if ((S.faith || 0) < relic.cost) return { ok: false, reason: `FP 不足（需 ${fmt(relic.cost)}，当前 ${fmt(S.faith || 0)}）` };
  S.faith -= relic.cost;
  spendRes('fp', relic.cost); buyRes('fp');
  line.pages = idx + 1;
  line.nextAt = line.days + beatGapAt(idx); // 购买后计时（拍板 26）：从完成这一页起算下一拍
  chronFeed(`寻访完成：「${relic.title}」——${relic.clue}`, '斋志');
  let toastText = `📖 残页寻访完成（${line.pages}/3）`;
  if (line.pages >= 3) {
    chronFeed(`残页 · 已补全（3/3）——「${def.name}」战线正式开放：第一纪「${def.era.name}」开始。`, '战线');
    toastText = `⚔️ 残页补全——「${def.name}」战线正式开放`;
  }
  save(S);
  dirty.religion = true;
  notify(`[宗教] ${relic.title}：寻访完成（${line.pages}/3）`, 'good', toastText);
  return { ok: true };
}

export function advanceStep(lineId, stepId) {
  if (!religionUnlocked()) return { ok: false, reason: '未解锁' };
  const def = FAITH_LINES.find(l => l.id === lineId);
  if (!def || !def.ready || !def.era) return { ok: false, reason: '该战线尚未开放' };
  const chron = ensureChron();
  const line = chron.lines[lineId];
  if (line.era === 'sealed') return { ok: false, reason: '战线已封存——先付 FP 同步' };
  if (line.era === 'synced') return { ok: false, reason: '本纪已同步（回看态）——不可重复推进' };
  if (!chainComplete(line)) return { ok: false, reason: '需先补全残页链（3/3）' };
  const step = def.era.steps.find(st => st.id === stepId);
  if (!step) return { ok: false, reason: '未知战线步骤' };
  if (line.steps[stepId] !== 'pending') return { ok: false, reason: '该拍已完成' };
  if (chapterNumOf(S) < step.chapter) return { ok: false, reason: `需推进至第 ${step.chapter} 章` };
  if ((S.faith || 0) < step.cost) return { ok: false, reason: `FP 不足（需 ${fmt(step.cost)}，当前 ${fmt(S.faith || 0)}）` };
  S.faith -= step.cost;
  spendRes('fp', step.cost); buyRes('fp');
  S.ep = (S.ep || 0) + step.epReward;
  gainRes('ep', step.epReward);
  line.steps[stepId] = 'done';
  chronFeed(`第一纪 · ${step.title}：${step.story}（+${fmt(step.epReward)} EP）`, '战线');
  save(S);
  dirty.religion = true;
  notify(`[宗教] 战线 · ${step.title} 完成（+${fmt(step.epReward)} EP）`, 'good', `⚔️ ${step.title}：战线推进`);
  return { ok: true };
}

export function syncSealed(lineId) {
  if (!religionUnlocked()) return { ok: false, reason: '未解锁' };
  const def = FAITH_LINES.find(l => l.id === lineId);
  if (!def || !def.ready) return { ok: false, reason: '该战线尚未开放' };
  const chron = ensureChron();
  const line = chron.lines[lineId];
  if (line.era !== 'sealed') return { ok: false, reason: '本纪未处于封存态' };
  if ((S.faith || 0) < SYNC_COST) return { ok: false, reason: `FP 不足（需 ${fmt(SYNC_COST)}，当前 ${fmt(S.faith || 0)}）` };
  S.faith -= SYNC_COST;
  spendRes('fp', SYNC_COST); buyRes('fp');
  const got = resolveSync(line);
  let ep = 0;
  for (const id of got) {
    const step = def.era.steps.find(st => st.id === id);
    if (!step) continue;
    ep += step.epReward;
    chronFeed(`已同步 · 回看「${step.title}」：${step.story}（+${fmt(step.epReward)} EP）`, '战线');
  }
  if (ep > 0) { S.ep = (S.ep || 0) + ep; gainRes('ep', ep); }
  chronFeed(`封存环 · 一键同步完成（补发 ${got.length} 拍${ep ? `，+${fmt(ep)} EP` : ''}）。已获进度与组织身份永久保留。`, '封存');
  save(S);
  dirty.religion = true;
  notify(`[宗教] 战线已同步（补发 ${got.length} 拍）`, 'good', '⚔️ 封存环 · 同步完成');
  return { ok: true, got };
}
