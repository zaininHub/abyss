// v3.15.0：宗教编年史——斋志 · 残页 / 战线多纪 / 封存-同步环 / 组织与誓约迁移 / 斋志 feed。
// 提案 §七 3.15「斋志与战线」的编排层：纯状态机与数值都在 data/faithCampaigns.js（零副作用），
// 本模块只做状态落账、资源结算、tick 推进与 feed 通知。
//
// 三线多纪（12-03 拍板）：中土 / 欧陆 / 西部，每线 eras[]（纪=有章节下限的完整故事段）。
// 线状态口径：eraState ∈ active（本纪进行中）/ dormant（下一纪已开但未到章节下限——
// 残页节拍照走，战线拍等章）/ sealed（封存 · 待同步）/ synced（已同步 · 可回看）/
// locked（占位线，3.16 前 only）。
//
// 时间口径（拍板 27）：节拍钟只累计在线游戏天——挂在 tickReligion 的 S.paused early-return
// 之后、主循环 dt 钳 10s（gameLoop）天然排除后台挂起；不用 Date.now() 差值，不入
// ABSOLUTE_CLOCK_PATHS（弹框暂停停循环，本就不再累计）。
// 转生口径（拍板 21）：编年史整体挂在 S.religion.chron（CROSS_RUN_KEYS 保留 religion）——
// 故事线进度跨转生保留；FP 本身跨转生保留是现状（'faith' 同在 CROSS_RUN_KEYS）。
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
  FAITH_LINES, FAITH_ORGS, initChronLine, eraSealNeeded, resolveSync, eraAfterSync, migratePlan,
  GATE_PROGRESS,
} from '../data/faithCampaigns.js';

// 通知注入：religions.js 在模块加载时把自己的 rlog/toastFn 接进来（避免反向 import 成环）。
let notifyFn = null;
export function setChronNotify(fn) { notifyFn = fn; }
function notify(msg, cls, toastText) { if (notifyFn) notifyFn(msg, cls, toastText); }

export { RELIC_FP_GATE, SYNC_COST, BEAT_GAPS, beatGapAt, FAITH_LINES, FAITH_ORGS };

// ===== 状态 ensuring（幂等；旧 shape 零损迁移）=====
// 显形进度暗线文案（60/70/80/90% 各一条）：只留氛围，不点破条件（12-03 拍板：游戏内不显示解锁条件）。
const GATE_RUMORS = [
  '斋志的纸页偶尔自行翻动——像有风，又不像风。',
  '香灰落在缺页处，隐约拼出半个残字。',
  '夜里能听见库房深处传来纸页摩擦的轻响。',
  '指尖抚过空白页，墨香若有若无——快了。',
];

// 旧 shape（v3.15.0 首日存档）：line.era ∈ 'active'|'sealed'|'synced'|'locked' + steps 平铺——
// 迁移为 eraIdx:0 + eraState 同名映射 + steps 嵌套进第一纪 id 下；'locked' 旧值直接按当前章重建。
export function ensureChron() {
  if (!S.religion) S.religion = {};
  const r = S.religion;
  if (!r.chron) {
    r.chron = { migrated: false, oath: { history: [] }, feed: [], lines: {} };
  }
  const chron = r.chron;
  if (!chron.oath) chron.oath = { history: [] };
  if (!chron.feed) chron.feed = [];
  if (!chron.lines) chron.lines = {};
  const ch = chapterNumOf(S);
  // 线级章门（12-03 拍板分批解锁 ch3/6/9）：seenCh 记录已见最高章，
  // ch > seenCh 才算跨章——跨章建账播报「新战线显现」；加载老档（seenCh 未定义）静默不误报。
  const crossed = chron.seenCh !== undefined && ch > chron.seenCh;
  chron.seenCh = Math.max(chron.seenCh || 0, ch);
  for (const def of FAITH_LINES) {
    let line = chron.lines[def.id];
    if (line && line.eraState === undefined) {
      // —— 旧 shape 迁移（org 字段等其余键原样保留）——
      if (line.era === 'locked' || !def.ready || !def.eras) {
        delete chron.lines[def.id]; // 占位旧档：清除后按新表+线级章门重建（占位线无进度可保）
        line = null;
      } else {
        const era0 = def.eras[0];
        const nested = {};
        nested[era0.id] = { ...(line.steps || {}) };
        line.eraIdx = 0;
        line.eraState = line.era; // active/sealed/synced 三态同名直迁
        line.steps = nested;
        delete line.era;
      }
    }
    if (line && line.gateMet === undefined) {
      // 旧档无 per-line 显形闩：全局闩或已有残页进度 → 视为已显形（不回退进度）。
      line.gateMet = !!(chron.gateMet || (line.pages || 0) > 0);
      line.gateAnn = line.gateMet ? 1 : 0;
    }
    if (!line) {
      if (def.ready && def.eras && def.eras.length) {
        // 线级章门（12-03 拍板分批解锁）：未到显现章不建账（渲染出预告行）；旧档已有账不回删。
        if (ch < (def.gateChapter || 0)) continue;
        // §2.4：老档已过各纪末章 → 已同步·可回看，不补课不补偿。
        const nl = initChronLine(ch, def.eras);
        nl.gateMet = false; nl.gateAnn = 0;
        chron.lines[def.id] = nl;
        if (crossed) {
          chronFeed(`新战线显现：「${def.name}」——斋志添了新的残页。`, '战线');
          notify(`[宗教] 战线 · ${def.name}显现`, 'good', `⚔️ 新战线显现：${def.name}`);
        }
      } else {
        // 占位线（ready:false）固定 locked——只为组织迁移提供落点。
        chron.lines[def.id] = { days: 0, pages: 0, nextAt: 0, eraState: 'locked', eraIdx: 0, steps: {}, lastCh: ch };
      }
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
  for (const def of FAITH_LINES) {
    const line = chron.lines[def.id];
    if (!def.ready || !line) continue;
    // 门槛一 · 显形产出门（逐线抬升 gateRate，带闩）。进度暗线只进斋志，不点破条件（12-03 拍板）。
    if (!line.gateMet) {
      const frac = relicGateRate() / (def.gateRate || RELIC_FP_GATE);
      GATE_PROGRESS.forEach((t, i) => {
        if (frac >= t && (line.gateAnn || 0) < t) {
          line.gateAnn = t;
          chronFeed(GATE_RUMORS[i], '斋志');
        }
      });
      if (frac >= 1) {
        line.gateMet = true;
        chronFeed(`斋志有缺页——「${def.name}」的残页开始显形（残页链开启）。`, '斋志');
        notify(`[宗教] 斋志 · ${def.name} 残页链开启`, 'good', `📖 「${def.name}」的残页开始显形`);
      }
      continue; // 未显形：这线的节拍/播报/章变更都不走
    }
    const eraState = line.eraState || 'locked';
    // 门槛二 · 节拍门：在线游戏天累计（1 天 = SEC_PER_DAY 秒）。
    // 封存停走（封存只锁新拍）；synced/dormant 照走——残页是常驻内容，不等战线开纪。
    if (eraState !== 'sealed' && eraState !== 'locked' && !chainComplete(line, (def.relics || []).length)) {
      line.days += dt / SEC_PER_DAY;
    }
    // 新页现世播报（每页一次：line.ann 记录已播报到的页序）
    const relics = def.relics || [];
    if (relics.length && line.pages > 0 && line.pages < relics.length && (line.ann || 0) < line.pages
      && line.days >= (line.nextAt || 0)) {
      line.ann = line.pages;
      chronFeed(`残页现世：「${relics[line.pages].title}」——斋志可寻访。`, '斋志');
      notify(`[宗教] 斋志 · 残页现世：「${relics[line.pages].title}」`, 'good', `📖 残页现世：「${relics[line.pages].title}」`);
    }
    if (eraState === 'locked' || eraState === 'synced') continue; // 这两态没有「本章的事」
    // 章节变更块（§2.2 封存环 + 多纪 dormant→active 激活）：只在真实跨章时跑一次
    if (ch !== line.lastCh) {
      const prevCh = line.lastCh;
      line.lastCh = ch;
      const eras = def.eras || [];
      const curEra = eras[line.eraIdx || 0];
      if (eraState === 'dormant' && curEra && ch >= (curEra.floorCh || 0)) {
        line.eraState = 'active';
        chronFeed(`「${eraName(def, line)}」现世——战线开拍。`, '战线');
        notify(`[宗教] 战线 · ${eraName(def, line)}现世`, 'good', `⚔️ ${eraName(def, line)}——战线开拍`);
      } else if (eraState === 'active' && eraSealNeeded(line, prevCh, ch, curEra)) {
        line.eraState = 'sealed';
        chronFeed(`进入新章——「${eraName(def, line)}」未拾取的拍被封存。已获进度保留；付 FP 可一键同步（补发剧情与奖励）。`, '封存');
        notify(`[宗教] 战线 · ${eraName(def, line)}已封存（可付 FP 同步回看）`, 'warn', '⚔️ 战线拍被封存——可在宗教面板同步');
      }
    }
  }
}

function eraName(def, line) {
  const era = (def.eras || [])[line.eraIdx || 0];
  return era ? era.name : def.name;
}

// ===== 玩家动作：寻访残页 / 推进战线 / 一键同步 =====
export function buyRelicPage(lineId, idx) {
  if (!religionUnlocked()) return { ok: false, reason: '未解锁' };
  const def = FAITH_LINES.find(l => l.id === lineId);
  if (!def || !def.ready) return { ok: false, reason: '该战线尚未开放' };
  const chron = ensureChron();
  const line = chron.lines[lineId];
  if (!line) return { ok: false, reason: '该战线尚未开放' };
  if (!line.gateMet) return { ok: false, reason: '残页尚未显形——斋志仍在感应' };
  const eraState = line.eraState || 'locked';
  if (eraState === 'sealed') return { ok: false, reason: '战线封存中——先同步再寻访' };
  if (eraState === 'locked') return { ok: false, reason: '该战线尚未开放' };
  const relics = def.relics || [];
  const relic = relics[idx];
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
  let toastText = `📖 残页寻访完成（${line.pages}/${relics.length}）`;
  if (line.pages >= relics.length) {
    const curEra = (def.eras || [])[line.eraIdx || 0];
    if (eraState === 'dormant') {
      chronFeed(`残页 · 已补全（${relics.length}/${relics.length}）——「${def.name}」战线集结完毕，推进至第 ${curEra ? curEra.floorCh : '?'} 章后开纪。`, '战线');
      toastText = `⚔️ 残页补全——「${def.name}」战线集结完毕`;
    } else {
      chronFeed(`残页 · 已补全（${relics.length}/${relics.length}）——「${def.name}」战线正式开放：「${eraName(def, line)}」开始。`, '战线');
      toastText = `⚔️ 残页补全——「${def.name}」战线正式开放`;
    }
  }
  save(S);
  dirty.religion = true;
  notify(`[宗教] ${relic.title}：寻访完成（${line.pages}/${relics.length}）`, 'good', toastText);
  return { ok: true };
}

export function advanceStep(lineId, stepId) {
  if (!religionUnlocked()) return { ok: false, reason: '未解锁' };
  const def = FAITH_LINES.find(l => l.id === lineId);
  if (!def || !def.ready || !def.eras) return { ok: false, reason: '该战线尚未开放' };
  const chron = ensureChron();
  const line = chron.lines[lineId];
  const eraState = line.eraState || 'locked';
  if (eraState === 'sealed') return { ok: false, reason: '本纪已封存——先付 FP 同步' };
  if (eraState === 'synced') return { ok: false, reason: '本纪已同步（回看态）——等待下一纪开拍' };
  if (eraState === 'dormant') {
    const era = def.eras[line.eraIdx || 0];
    return { ok: false, reason: `「${era ? era.name : def.name}」需推进至第 ${era ? era.floorCh : '?'} 章后开拍` };
  }
  if (eraState !== 'active') return { ok: false, reason: '该战线尚未开放' };
  if (!chainComplete(line, (def.relics || []).length)) return { ok: false, reason: `需先补全残页链（${(def.relics || []).length}/${(def.relics || []).length}）` };
  const era = def.eras[line.eraIdx || 0];
  const step = era && (era.steps || []).find(st => st.id === stepId);
  if (!step) return { ok: false, reason: '未知战线步骤' };
  const dict = line.steps[era.id] || (line.steps[era.id] = {});
  if (dict[stepId] !== 'pending') return { ok: false, reason: '该拍已完成' };
  if (chapterNumOf(S) < step.chapter) return { ok: false, reason: `需推进至第 ${step.chapter} 章` };
  if ((S.faith || 0) < step.cost) return { ok: false, reason: `FP 不足（需 ${fmt(step.cost)}，当前 ${fmt(S.faith || 0)}）` };
  S.faith -= step.cost;
  spendRes('fp', step.cost); buyRes('fp');
  S.ep = (S.ep || 0) + step.epReward;
  gainRes('ep', step.epReward);
  dict[stepId] = 'done';
  chronFeed(`${era.name} · ${step.title}：${step.story}（+${fmt(step.epReward)} EP）`, '战线');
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
  if ((line.eraState || 'locked') !== 'sealed') return { ok: false, reason: '本纪未处于封存态' };
  if ((S.faith || 0) < SYNC_COST) return { ok: false, reason: `FP 不足（需 ${fmt(SYNC_COST)}，当前 ${fmt(S.faith || 0)}）` };
  S.faith -= SYNC_COST;
  spendRes('fp', SYNC_COST); buyRes('fp');
  const curEra = (def.eras || [])[line.eraIdx || 0];
  const got = resolveSync(line, curEra);
  let ep = 0;
  for (const id of got) {
    const step = curEra && (curEra.steps || []).find(st => st.id === id);
    if (!step) continue;
    ep += step.epReward;
    chronFeed(`已同步 · 回看「${step.title}」：${step.story}（+${fmt(step.epReward)} EP）`, '战线');
  }
  if (ep > 0) { S.ep = (S.ep || 0) + ep; gainRes('ep', ep); }
  // 同步后开下一纪（多纪推进；无下一纪=本线故事讲完一段，世界不关灯）
  const next = eraAfterSync(line, def.eras, chapterNumOf(S));
  if (next) {
    const reachable = chapterNumOf(S) >= (next.floorCh || 0);
    chronFeed(`「${next.name}」${reachable ? '现世——战线开拍' : `已排上日程——推进至第 ${next.floorCh} 章后开拍`}。`, '战线');
  }
  chronFeed(`封存环 · 一键同步完成（补发 ${got.length} 拍${ep ? `，+${fmt(ep)} EP` : ''}）。已获进度与组织身份永久保留。`, '封存');
  save(S);
  dirty.religion = true;
  notify(`[宗教] 战线已同步（补发 ${got.length} 拍）`, 'good', '⚔️ 封存环 · 同步完成');
  return { ok: true, got };
}
