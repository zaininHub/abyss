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
import { ledgerPeek, ledgerTake } from '../core/flowEngine.js';
import { moodMultFor } from '../data/threads.js';
import { policyMult } from '../data/policies.js';
import { leaderGlobalMult } from './threadBinding.js';
import { chapterNumOf } from '../core/chapterGates.js';
import { SEC_PER_DAY, SEC_PER_GAMEHOUR } from '../core/time.js';
import {
  BUILDINGS, buildingCost, buildingDays, orgsOfLine, lineByOrg,
  ORG_UPG, ORG_UPG_FP_EFF, ORG_UPG_RELIC_DISCOUNT, ORG_UPG_RELIC_DISCOUNT_CAP,
  ORG_UPG_CHIP_MULT, ORG_UPG_SLOT, RIVALRY, UNITY_LOYALTY_PER_POINT,
  CORE_BUILDINGS, coreBuildingCost, coreBuildingDays, coreBuildingsByLine,
  splitChapterOf, coreBuildingUnlocked, CORE_UNLOCK_LV, coreRelicDiscount, coreLoyalBonus,
} from '../data/faithBuildings.js';
import { enqueueHiddenPets, petReligionRelicDiscount, petReligionStepDiscount } from '../data/pets.js'; // v4.8.7：隐藏异兽的含蓄日志与宗教系效果
import { religionUnlocked, templeFaithPerSec, secretSanctumLv, secretSanctumFactor, faithCap } from '../data/religions.js';
import {
  RELIC_FP_GATE, SYNC_COST, relicSearchDays, chainComplete, stepCost, stepDays,
  FAITH_LINES, FAITH_ORGS, initChronLine, eraSealNeeded, resolveSync, eraAfterSync,
  GATE_PROGRESS, DEFAULT_ORG_BY_LINE,
  DUTY, ORG_SLOT_BASE, dutyTierOf, RECAP_DAYS,
} from '../data/faithCampaigns.js';
import { startTimed, timedDone, timedRemainDays, fmtRemainDays } from '../core/timed.js'; // v5.2.0：游戏天任务单一真源

// 隐藏异兽：残页/分宗达成时先入队，由异兽帧按游戏天逐条写日志（不暴露具体条件）
function flushHiddenPetLogs(st = S) {
  enqueueHiddenPets(st);
}

// 通知注入：religions.js 在模块加载时把自己的 rlog/toastFn 接进来（避免反向 import 成环）。
let notifyFn = null;
export function setChronNotify(fn) { notifyFn = fn; }
function notify(msg, cls, toastText) { if (notifyFn) notifyFn(msg, cls, toastText); }

export { RELIC_FP_GATE, SYNC_COST, FAITH_LINES, FAITH_ORGS };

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
        line.eraState = line.era || 'locked'; // 三态同名直迁；损坏档（era 缺省）落 locked 不悬空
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
        chron.lines[def.id] = { pages: 0, search: null, stepTask: null, eraState: 'locked', eraIdx: 0, steps: {}, lastCh: ch };
      }
    }
    // v5.2.0：节拍钟（days / nextAt / ann）随寻访任务改版退役——旧档字段直接清掉，
    //   不保留「虽然不读但还在存档里」的死字段（无死数据纪律）。
    const cur = chron.lines[def.id];
    if (cur) {
      delete cur.days; delete cur.nextAt; delete cur.ann;
      if (cur.search === undefined) cur.search = null;
      if (cur.stepTask === undefined) cur.stepTask = null;
    }
  }
    // v4.4.0 P2：宗教线程池账本（占用型 EP→FP，拍板③/设计稿 §4.1）
  if (!r.duty || typeof r.duty !== 'object') r.duty = { state: 'ok', debtGh: 0, days: 0, off: {}, _gh: 2 };
  if (!r.duty.off) r.duty.off = {};
  if (r.duty._gh === undefined) r.duty._gh = 2;
  ensureBuildings();
  return chron;
}

// v4.2.0 组织时代：migrateLegacyBranch 已随八分支退役删除。
// 组织归属改由残页链补全时指派默认组织（见 buyRelicPage），P3 起改由发源地建筑决定。

// ===== 斋志 feed（§2.3：数组全量持久化 + 渲染最近 30 条 + 折叠更早）=====
export function chronFeed(txt, tag, opts = {}) {
  const chron = ensureChron();
  chron.feed.push({ t: Date.now(), txt, tag: tag || '' });
  if (chron.feed.length > 200) chron.feed.splice(0, chron.feed.length - 200); // 存档防膨胀：全量持久化但封顶 200 条
  // v5.6：宗室点击动作已原地刷新，不再借 feed 置脏触发整块重渲（dirty:false）。
  if (opts.dirty !== false) dirty.religion = true; // feed 变化必须立刻重渲面板，否则条目要等下一次交互才出现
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
  mult *= secretSanctumFactor('star_hall');
  mult *= researchMult('faith');
  mult *= leaderGlobalMult();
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
    // 门槛二 · 寻访工期（v5.2.0）：残页寻访是游戏天任务，到点即完成并开下一页。
    //   残页是常驻内容，不随战线封存/回看冻结——封存只锁战线新拍，不影响寻访。
    if (line.search && timedDone(line.search, S)) {
      const relics = def.relics || [];
      completeRelic(line, def, relics[line.search.idx]);
      save(S);
      dirty.religion = true;
    }
    // 战线推进任务（v5.2.0）：同一时间只跑一拍，到点落账并播剧情。
    if (line.stepTask && timedDone(line.stepTask, S)) {
      const task = line.stepTask;
      line.stepTask = null;
      const era = (def.eras || []).find(e => e.id === task.eraId);
      const step = era && (era.steps || []).find(st => st.id === task.stepId);
      if (era && step) completeStep(line, def, era, step);
      save(S);
      dirty.religion = true;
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
        chronFeed(`进入新章——「${eraName(def, line)}」未拾取的拍被封存。已获进度保留；付 FP 可一键同步（补发剧情）。`, '封存');
        notify(`[宗教] 战线 · ${eraName(def, line)}已封存（可付 FP 同步回看）`, 'warn', '⚔️ 战线拍被封存——可在宗教面板同步');
      }
    }
  }
}

function eraName(def, line) {
  const era = (def.eras || [])[line.eraIdx || 0];
  return era ? era.name : def.name;
}

// v5.2.0：一拍完成的落账单一真源——进度、首通标记、剧情播报、本纪收尾都只在这里写一次。
//   由 tick（任务到点）与 syncSealed（一键同步）之外的所有路径共用；syncSealed 只补剧情不推进。
function completeStep(line, def, era, step) {
  const dict = line.steps[era.id] || (line.steps[era.id] = {});
  line.claimed = line.claimed || {};
  const cDict = line.claimed[era.id] || (line.claimed[era.id] = {});
  const firstTime = !cDict[step.id];
  dict[step.id] = 'done';
  cDict[step.id] = true;
  chronFeed(`${era.name} · ${step.title}：${step.story}${firstTime ? '' : '（回看）'}`, '战线');
  // 本纪全部拍点完成 → 直接「已同步」（内容都看过，无需付 FP 封存回看）→ 推进下一纪。
  //   封存态下补完最后一拍同样收敛到已同步（不再要求额外付 FP 同步已亲手做完的纪）。
  const allDone = (era.steps || []).every(st2 => dict[st2.id] === 'done');
  if (!allDone) return;
  if (line.eraState === 'sealed') resolveSync(line, era);
  if (line.eraState === 'active' || line.eraState === 'sealed') {
    line.eraState = 'synced';
    const chNow = chapterNumOf(S);
    const nextEra = eraAfterSync(line, def.eras, chNow);
    if (nextEra) {
      chronFeed(`「${era.name}」内容齐备——「${nextEra.name}」${chNow >= nextEra.floorCh ? '开拍' : `排上日程（第 ${nextEra.floorCh} 章后开拍）`}。`, '战线');
      notify('', 'good', `⚔️ ${nextEra.name}`);
    } else {
      chronFeed(`「${era.name}」内容齐备——「${def.name}」的故事仍在续写。`, '战线');
    }
  }
}

// ===== 玩家动作：寻访残页 / 推进 / 一键同步 =====
// v5.2.0（用户 12-11 反馈 1/7）：寻访不再即时到账——付 FP 起一个游戏天任务，
//   面板上用同一条进度条展示，到点由 stepChronicle 结算。封存只锁战线新拍，不影响寻访。
export function buyRelicPage(lineId, idx) {
  if (!religionUnlocked()) return { ok: false, reason: '未解锁' };
  const def = FAITH_LINES.find(l => l.id === lineId);
  if (!def || !def.ready) return { ok: false, reason: '该战线尚未开放' };
  const chron = ensureChron();
  const line = chron.lines[lineId];
  if (!line) return { ok: false, reason: '该战线尚未开放' };
  if (!line.gateMet) return { ok: false, reason: '残页尚未显形——斋志仍在感应' };
  if ((line.eraState || 'locked') === 'locked') return { ok: false, reason: '该战线尚未开放' };
  const relics = def.relics || [];
  const relic = relics[idx];
  if (!relic) return { ok: false, reason: '未知残页' };
  if (idx !== (line.pages || 0)) return { ok: false, reason: '请按顺序寻访残页' };
  if (line.search) return { ok: false, reason: '上一页仍在寻访中' };
  const disc = Math.min(0.30, relicDiscount(line.splitOrg || line.org) + coreRelicDiscount(lineId, S));
  // v4.8.7 残页蠹：出战时残页寻访再 -8%（乘法叠加，避免被 30% 上限吃掉）
  const petDisc = petReligionRelicDiscount(S);
  const totalDisc = 1 - (1 - disc) * (1 - petDisc);
  const cost = Math.max(1, Math.round(relic.cost * (1 - totalDisc))); // §5.1 堂口折扣 + v4.8.7 藏经阁/缮写室/图腾柱寻访折扣
  if ((S.faith || 0) < cost) return { ok: false, reason: `FP 不足（需 ${fmt(cost)}，当前 ${fmt(S.faith || 0)}）` };
  const task = startTimed(S, relicSearchDays(idx));
  if (!task) return { ok: false, reason: '寻访工期配置异常' };
  S.faith -= cost;
  spendRes('fp', cost); buyRes('fp');
  line.search = { idx, ...task };
  flushHiddenPetLogs(S);
  save(S);
  dirty.religion = true;
  notify('', 'good', `📖 开始寻访「${relic.title}」`);
  return { ok: true, days: task.durDays, remain: timedRemainDays(line.search, S), text: fmtRemainDays(timedRemainDays(line.search, S)) };
}

// 寻访到点的落账（tick 调用）：页数 +1、组织归属、残页链补全的收尾叙事。
function completeRelic(line, def, relic) {
  const relics = def.relics || [];
  line.pages = (line.pages || 0) + 1;
  line.search = null;
  if (relic) {
    chronFeed(`寻访完成：「${relic.title}」——${relic.clue}`, '斋志');
    notify(`[宗教] 斋志 · 寻访完成：「${relic.title}」`, 'good', `📖 寻访完成：「${relic.title}」`);
  }
  if (line.pages >= relics.length) {
    // v4.2.0 组织时代：残页补全即指派默认组织（组织身份跨封存/转生保留；P3 起由发源地建筑接管归属）
    if (!line.org) {
      const defOrg = DEFAULT_ORG_BY_LINE[def.id];
      if (defOrg && FAITH_ORGS[defOrg]) {
        line.org = defOrg;
        const org = FAITH_ORGS[defOrg];
        chronFeed(`组织身份确立：${org.icon} ${org.name}（${org.dir}）——${org.motto}`, '组织');
      }
    }
    const curEra = (def.eras || [])[line.eraIdx || 0];
    const where = line.eraState === 'dormant'
      ? `（第 ${curEra ? curEra.floorCh : '?'} 章后开纪）`
      : (curEra ? `：「${eraName(def, line)}」随章节推进` : '');
    chronFeed(`残页寻访完成——「${def.name}」战线${where}。`, '战线');
    notify('', 'good', `📖 「${def.name}」残页齐备`);
  }
}

// ───────────────────────── 发源地建筑 + 组织发展 + 对抗（v4.4.0 P3，设计稿 §3/§5/§6） ─────────────────────────

// 幂等建账：S.religion.buildings / orgs / rivalry（旧档零迁移——undefined 补空表）
export function ensureBuildings(st = S) {
  if (!st.religion) return;
  if (!st.religion.buildings) st.religion.buildings = {};
  if (!st.religion.orgs) st.religion.orgs = {};
  if (!st.religion.rivalry) st.religion.rivalry = {};
  if (!st.religion.npc) st.religion.npc = {};
  for (const b of BUILDINGS) {
    if (!st.religion.buildings[b.id]) st.religion.buildings[b.id] = { lv: 0, startedAt: null, startLv: 0 };
  }
  // v4.8.7：共同香火通用建筑建档（分宗前共用）
  for (const b of CORE_BUILDINGS) {
    if (!st.religion.buildings[b.id]) st.religion.buildings[b.id] = { lv: 0, startedAt: null, startLv: 0 };
  }
  // v4.6.64：组织忠诚度字段幂等迁移（宗室线程产忠诚度，投喂筹码消耗）
  for (const o of Object.values(st.religion.orgs)) { if (o && o.loyalty === undefined) o.loyalty = 0; }
}

function oRec(orgId, st = S) {
  return (st.religion && st.religion.orgs && st.religion.orgs[orgId]) || null;
}
export function dutyDays(st = S) {
  return (st.religion && st.religion.duty && st.religion.duty.days) || 0;
}

// v4.8.7：当前线路线的玩家组织（分宗后才有；未分宗返回 null）
export function chosenOrgOfLine(lineId, st = S) {
  const line = st.religion && st.religion.chron && st.religion.chron.lines && st.religion.chron.lines[lineId];
  return (line && line.splitOrg) || null;
}
// 组织是否属于玩家当前路线：分宗后只认 splitOrg；未分宗沿用旧档（已建发源地即可操作）
export function orgChosen(orgId, st = S) {
  const def = BUILDINGS.find(b => b.org === orgId);
  if (!def) return false;
  const line = st.religion && st.religion.chron && st.religion.chron.lines && st.religion.chron.lines[def.line];
  if (line && line.splitOrg) return line.splitOrg === orgId;
  return orgLive(orgId, st);
}
// 路线 + 发源地双门：真正可经营/可招募的玩家组织
export function orgActive(orgId, st = S) {
  return orgChosen(orgId, st) && orgLive(orgId, st);
}

// 建筑开工（建造/升级同管道）：即付 FP，N 游戏天完工（离线不推进——days 是在线节拍钟）
export function buyBuilding(bid, st = S) {
  if (!religionUnlocked()) return { ok: false, reason: '未解锁' };
  ensureBuildings(st);
  const def = BUILDINGS.find(b => b.id === bid);
  if (!def) return { ok: false, reason: '未知建筑' };
  const chron = ensureChron();
  const line = chron.lines[def.line];
  // §3：建筑随战线显现（gateMet=显形门）后即可营建——建造即解锁对应组织（line.org 只是战线初始阵营叙事）
  if (!line || (!line.splitOrg && !line.gateMet)) return { ok: false, reason: '该战线尚未显现——斋志仍在感应' };
  // v4.8.7：分宗后互斥——只有所选路线的发源地可营建
  if (line.splitOrg && line.splitOrg !== def.org) {
    return { ok: false, reason: `本线已归 ${orgName(line.splitOrg)}，另一路线不可营建` };
  }
  const rec = st.religion.buildings[bid];
  if (rec.startedAt !== null) return { ok: false, reason: '已在营建中' };
  const nextLv = rec.lv + 1;
  if (nextLv > def.maxLv) return { ok: false, reason: '已达最高规模' };
  const cost = buildingCost(def, nextLv);
  if ((S.faith || 0) < cost) return { ok: false, reason: `FP 不足（需 ${fmt(cost)}，当前 ${fmt(S.faith || 0)}）` };
  S.faith -= cost;
  spendRes('fp', cost); buyRes('fp');
  rec.startedAt = dutyDays(st);
  rec.startLv = rec.lv;
  chronFeed(`「${def.name}」破土动工（${buildingDays(def.line)} 天后落成）`, '营造');
  save(S); dirty.religion = true;
  return { ok: true, cost };
}

// v4.8.7：共同香火通用建筑开工——分宗前共用；同线同时只开一个工地
export function buyCoreBuilding(bid, st = S) {
  if (!religionUnlocked()) return { ok: false, reason: '未解锁' };
  ensureBuildings(st);
  const def = CORE_BUILDINGS.find(b => b.id === bid);
  if (!def) return { ok: false, reason: '未知建筑' };
  const lineDef = FAITH_LINES.find(l => l.id === def.line);
  if (!lineDef) return { ok: false, reason: '未知战线' };
  if (chapterNumOf(S) < (lineDef.gateChapter || 0)) return { ok: false, reason: '该战线尚未开放' };
  const rec = st.religion.buildings[bid];
  if (rec.startedAt !== null) return { ok: false, reason: '已在营建中' };
  if (!coreBuildingUnlocked(def, st)) {
    const list = coreBuildingsByLine(def.line);
    const prev = list[list.findIndex(b => b.id === def.id) - 1];
    return { ok: false, reason: `需先将「${prev ? prev.name : '前置建筑'}」升至 ${CORE_UNLOCK_LV} 级` };
  }
  const nextLv = rec.lv + 1;
  if (nextLv > def.maxLv) return { ok: false, reason: '已达最高规模' };
  // v5.0 反馈②：取消「同线单工地」限制——同一条战线可同时建造/升级多座建筑。
  const cost = coreBuildingCost(def, nextLv);
  if ((S.faith || 0) < cost) return { ok: false, reason: `FP 不足（需 ${fmt(cost)}，当前 ${fmt(S.faith || 0)}）` };
  S.faith -= cost;
  spendRes('fp', cost); buyRes('fp');
  rec.startedAt = dutyDays(st);
  rec.startLv = rec.lv;
  const days = coreBuildingDays(def, nextLv);
  chronFeed(`「${def.name}」开工（${days} 天后落成）`, '营造');
  save(S); dirty.religion = true;
  return { ok: true, cost, days };
}

// v4.8.7：分宗——一次性路线选择；选定后另一路线转为系统 NPC 对立组织
export function splitLine(lineId, orgId, st = S) {
  if (!religionUnlocked()) return { ok: false, reason: '未解锁' };
  const def = FAITH_LINES.find(l => l.id === lineId);
  if (!def || !def.ready) return { ok: false, reason: '该战线尚未开放' };
  const chron = ensureChron();
  const line = chron.lines[lineId];
  if (!line) return { ok: false, reason: '该战线尚未开放' };
  if (line.splitOrg) return { ok: false, reason: `本线已分宗至 ${orgName(line.splitOrg)}` };
  const needCh = splitChapterOf(lineId);
  if (chapterNumOf(S) < needCh) return { ok: false, reason: `需推进至第 ${needCh} 章才能分宗` };
  const orgs = orgsOfLine(lineId);
  if (!orgs.includes(orgId)) return { ok: false, reason: '该组织不属于本线' };
  line.splitOrg = orgId;
  line.org = orgId; // 叙事/旧字段同步
  line.splitAt = dutyDays(st);
  const rival = orgs.find(o => o !== orgId) || null;
  st.religion.npc = st.religion.npc || {};
  st.religion.npc[lineId] = { org: rival, power: 0, wins: 0, losses: 0, streak: 0, pity: 0 };
  chronFeed(`「${def.name}」分宗：${orgName(orgId)} 立为本线正统，${orgName(rival)} 转入对立。`, '组织');
  notify('', 'good', `⚖️ 「${def.name}」已分宗：${orgName(orgId)}`); // v5.0：手动点击不写日志，仅 toast
  flushHiddenPetLogs(S);
  save(S); dirty.religion = true;
  return { ok: true, org: orgId, rival };
}

// NPC 对立组织（分宗后惰性建账；未分宗返回 null）
export function npcOf(lineId, st = S) {
  const line = st.religion && st.religion.chron && st.religion.chron.lines && st.religion.chron.lines[lineId];
  const playerOrg = line && line.splitOrg;
  if (!playerOrg) return null;
  const orgs = orgsOfLine(lineId);
  const rival = orgs.find(o => o !== playerOrg) || orgs[0];
  st.religion.npc = st.religion.npc || {};
  const n = st.religion.npc[lineId] || (st.religion.npc[lineId] = { org: rival, power: 0, wins: 0, losses: 0, streak: 0, pity: 0 });
  if (n.org !== rival) n.org = rival;
  return n;
}

// 团结度（组织强度）：Σ 建筑属性点
export function unityOf(orgId, st = S) {
  ensureBuildings(st);
  let u = 0;
  for (const b of BUILDINGS) {
    if (b.org !== orgId) continue;
    const line = st.religion && st.religion.chron && st.religion.chron.lines && st.religion.chron.lines[b.line];
    if (line && line.splitOrg && line.splitOrg !== b.org) continue; // 分宗后未选路线不再提供强度
    const rec = st.religion.buildings[b.id];
    u += (rec ? rec.lv : 0) * (b.unityPerLv || 0);
  }
  return u;
}
// v4.6.66（用户 12-05 第 4 条）：对抗筹码属性总值（发源地建筑 chipsPerLv 累计）——
//   此前 chipsPerLv 只用于文案、从未生效；现并入 chipMult（每点 +10% 投喂所得）。
export function rallyChipsOf(orgId, st = S) {
  ensureBuildings(st);
  let c = 0;
  for (const b of BUILDINGS) {
    if (b.org !== orgId) continue;
    const line = st.religion && st.religion.chron && st.religion.chron.lines && st.religion.chron.lines[b.line];
    if (line && line.splitOrg && line.splitOrg !== b.org) continue;
    const rec = st.religion.buildings[b.id];
    c += (rec ? rec.lv : 0) * (b.chipsPerLv || 0);
  }
  return c;
}
// 组织忠诚度存量（宗室线程产出；投喂筹码消耗）
export function loyaltyOf(orgId, st = S) {
  const o = oRec(orgId, st);
  return o ? (o.loyalty || 0) : 0;
}
// 对抗筹码存量
export function chipsOf(orgId, st = S) {
  const o = oRec(orgId, st);
  return o ? (o.chips || 0) : 0;
}
// 线内组织战力 = 团结度×驻扎数 + 筹码
export function powerOf(orgId, st = S) {
  const n = dutyPool(st).filter(c => c.org === orgId).length;
  return unityOf(orgId, st) * n + chipsOf(orgId, st);
}
// 组织是否可驻扎（发源地建成）
export function orgLive(orgId, st = S) {
  ensureBuildings(st);
  const def = BUILDINGS.find(b => b.org === orgId);
  if (!def) return false;
  const rec = st.religion.buildings[def.id];
  return !!(rec && rec.lv >= 1);
}

// 筹码投喂：忠诚度 → 对抗值（线内资源，非全局）。v4.6.64：FP 计价改忠诚度计价。
// v4.6.68（用户 12-05）：n='all' 一次性把该组织全部忠诚换成对抗值（含零头），线性等价于分次投喂。
export function feedChips(orgId, n = 1, st = S) {
  if (!religionUnlocked()) return { ok: false, reason: '未解锁' };
  ensureBuildings(st);
  const def = BUILDINGS.find(b => b.org === orgId);
  if (!def) return { ok: false, reason: '未知组织' };
  if (!orgChosen(orgId, st)) return { ok: false, reason: '本线已归另一路线，无法供奉' };
  const rec = st.religion.buildings[def.id];
  if (!rec || rec.lv < 1) return { ok: false, reason: '发源地尚未落成' };
  const o = st.religion.orgs[orgId] || (st.religion.orgs[orgId] = { lv: 0, startedAt: null, chips: 0, wins: 0, loyalty: 0 });
  const all = n === 'all';
  const cost = all ? Math.max(0, Math.floor(o.loyalty || 0)) : RIVALRY.chipPerFeed * n;
  if (cost <= 0 || (o.loyalty || 0) < cost) return { ok: false, reason: '忠诚度不足' };
  o.loyalty -= cost;
  // 供奉换算：每 loyaltyPerChip 点忠诚 = chipMult 对抗值（线性等价，40 忠诚一批仍按比例换算）
  const gain = cost * chipMult(orgId) / RIVALRY.loyaltyPerChip;
  o.chips = (o.chips || 0) + gain;
  save(S);
  return { ok: true, cost, gain: Math.round(gain) };
}

// 组织升级：门槛=驻扎数（§5.1），5/8/12 游戏天完工
export function upgradeOrg(orgId, st = S) {
  if (!religionUnlocked()) return { ok: false, reason: '未解锁' };
  ensureBuildings(st);
  if (!orgActive(orgId, st)) return { ok: false, reason: '发源地尚未落成' };
  const o = st.religion.orgs[orgId] || (st.religion.orgs[orgId] = { lv: 0, startedAt: null, chips: 0, wins: 0 });
  if (o.startedAt !== null) return { ok: false, reason: '已在营建中' };
  const next = ORG_UPG.find(u => u.lv === (o.lv || 0) + 1);
  if (!next) return { ok: false, reason: '已是最高堂口' };
  const n = dutyPool(st).filter(c => c.org === orgId).length;
  if (n < next.needDuty) return { ok: false, reason: '人手尚不足以撑起更大的堂口' };
  o.startedAt = dutyDays(st);
  o.startLv = o.lv || 0;
  chronFeed(`「${orgName(orgId)}」开始整肃扩充（${next.days} 天后成事）`, '营造', { dirty: false });
  save(S);
  return { ok: true };
}

function orgName(orgId) {
  const org = FAITH_ORGS && FAITH_ORGS[orgId];
  return (org && org.name) || orgId;
}

// 建筑完工步进（在线节拍钟）：挂 stepChronicle 同一循环
export function stepBuildings(dt, st = S) {
  ensureBuildings(st);
  const days = dutyDays(st);
  let changed = false;
  // v4.8.7：共同香火通用建筑完工
  for (const def of CORE_BUILDINGS) {
    const rec = st.religion.buildings[def.id];
    if (rec && rec.startedAt !== null && days >= rec.startedAt + coreBuildingDays(def, rec.startLv + 1)) {
      rec.lv = rec.startLv + 1;
      rec.startedAt = null;
      chronFeed(`「${def.name}」落成（${rec.lv} 级）——${def.desc}`, '营造');
      changed = true;
    }
  }
  for (const def of BUILDINGS) {
    const rec = st.religion.buildings[def.id];
    if (rec.startedAt !== null && days >= rec.startedAt + buildingDays(def.line)) {
      rec.lv = rec.startLv + 1;
      rec.startedAt = null;
      chronFeed(`「${def.name}」落成（${rec.lv} 级）——${def.desc}`, '营造');
      changed = true;
    }
  }
  for (const [orgId, o] of Object.entries(st.religion.orgs || {})) {
    if (o.startedAt !== null) {
      const upg = ORG_UPG.find(u => u.lv === (o.startLv || 0) + 1);
      if (upg && days >= o.startedAt + upg.days) {
        o.lv = o.startLv + 1;
        o.startedAt = null;
        chronFeed(`「${orgName(orgId)}」扩充完成（堂口 ${o.lv}）——殿位、效率与筹码俱增`, '营造');
        changed = true;
      }
    }
  }
  if (changed) { save(S); dirty.religion = true; }
}

// v4.8.7：分宗后的 NPC 对立组织对抗——玩家只经营一侧，另一侧由系统按曲线成长。
//   对抗值只负责累积与衰减；真正的对决改为玩家手动触发（duelRivalry），不再自动开打。
function stepNpcRivalry(lineId, line, dt, st) {
  const days = dutyDays(st);
  const playerOrg = line.splitOrg;
  const npc = npcOf(lineId, st);
  if (!npc) return;
  const playerPow = powerOf(playerOrg, st);
  const ch = chapterNumOf(st);
  const base = 30 + ch * 8 + days * 0.35;
  let target = Math.max(base, playerPow * 0.9);
  if (npc.pity > 0) target *= 0.85; // 连败保底：下一场压制 NPC 声势（对决后清零）
  const dtDays = dt / SEC_PER_DAY;
  npc.power += (target - npc.power) * Math.min(1, dtDays * 2);
  if (npc.power < 0) npc.power = 0;
  if (playerPow === 0 && npc.power === 0) return;
  const r = st.religion.rivalry[lineId] || (st.religion.rivalry[lineId] = { diff: 0 });
  if ((r.coolUntil || 0) > days) {
    r.diff = (r.diff || 0) - (r.diff || 0) * RIVALRY.decayPerDay * dtDays;
    return;
  }
  if (r.lastResult) r.lastResult = null; // 冷静期结束，战果不再展示
  r.diff = (r.diff || 0) + (playerPow - npc.power) * dtDays;
  r.diff -= (r.diff || 0) * RIVALRY.decayPerDay * dtDays;
}

// 对决双方当前战力：分宗=玩家组织 vs NPC 声势；线内=两组织战力（团结×编制+筹码）
function duelPowers(lineId, d, st) {
  const pa = powerOf(d.a, st);
  if (d.kind === 'split') {
    const npc = npcOf(lineId, st);
    return [pa, npc ? (npc.power || 0) : 0];
  }
  return [pa, powerOf(d.b, st)];
}

function duelDaysLeft(r, st = S) {
  const d = r && r.duel;
  if (!d) return 0;
  return Math.max(0, Math.ceil((d.endDay || 0) - dutyDays(st)));
}

// 堂口等级联动：冷静期随等级缩短，对决奖惩随等级放大（Lv.0 保持基础值）。
export function duelCoolDays(lv = 0) {
  return Math.max(3, RIVALRY.coolDays - Math.max(0, Number(lv) || 0) * 3);
}
export function dutyCoolDays(lv = 0) {
  return Math.max(2, DUTY.coolDays - Math.max(0, Number(lv) || 0) * 2);
}
export function duelStakeMult(lv = 0) {
  return 1 + Math.max(0, Number(lv) || 0) * 0.2;
}

// 对决结算：沿用旧版筹码/胜场/冷静期/播报口径，只是延后到拔河结束才落账。
function finishDuel(lineId, r, st) {
  const d = r.duel;
  if (!d) return;
  const now = d.endDay || dutyDays(st);
  const playerWins = d.kind === 'split' ? d.pos >= 0 : null;
  const winnerId = d.pos >= 0 ? d.a : d.b;
  if (d.kind === 'split') {
    const playerOrg = d.a;
    const npc = npcOf(lineId, st);
    if (npc) {
      const po = st.religion.orgs[playerOrg] || (st.religion.orgs[playerOrg] = { lv: 0, startedAt: null, chips: 0, wins: 0, loyalty: 0 });
      const pName = orgName(playerOrg);
      const nName = orgName(npc.org);
      const poLv = po.lv || 0;
      const coolDays = duelCoolDays(poLv);
      const dutyDays = dutyCoolDays(poLv);
      const chipsBefore = po.chips || 0;
      const chipDelta = Math.max(RIVALRY.duelChipFloor, chipsBefore * RIVALRY.duelChipRate) * duelStakeMult(poLv);
      let delta = 0;
      if (playerWins) {
        po.wins = (po.wins || 0) + 1;
        po.streak = (po.streak || 0) + 1;
        po.chips = chipsBefore + chipDelta;
        delta = chipDelta;
        npc.losses = (npc.losses || 0) + 1;
        npc.streak = 0;
        npc.power *= po.streak >= 3 ? 1.10 : 0.88; // 连胜时回拉 NPC，避免玩家一路碾压
        npc.pity = 0;
        const winMsg = `对决！${pName} 压过 ${nName}——胜方声势大涨，获得 +${fmt(Math.round(delta))} 对抗值。`;
        chronFeed(winMsg, '对决', { dirty: false });
        notify(winMsg, 'good');
      } else {
        // 玩家败：只损失筹码并进入冷静期，线程全部保留，不会转投对立组织
        const loss = Math.min(chipsBefore, chipDelta);
        po.chips = Math.max(0, chipsBefore - loss);
        delta = -loss;
        po.streak = 0;
        po._coolUntil = now + dutyDays;
        npc.wins = (npc.wins || 0) + 1;
        npc.streak = (npc.streak || 0) + 1;
        npc.power *= 1.06;
        if (npc.streak >= 2) npc.pity = 1;
        const loseMsg = `对决！${nName} 压过 ${pName}——败方损失 ${fmt(Math.round(loss))} 对抗值，组织进入冷静期（${dutyDays} 天）。`;
        chronFeed(loseMsg, '对决', { dirty: false });
        notify(loseMsg, 'bad');
      }
      r.coolUntil = now + coolDays;
      r.lastResult = {
        win: playerWins,
        delta,
        winDelta: playerWins ? chipDelta : 0,
        lossDelta: playerWins ? 0 : -delta,
        winner: playerWins ? playerOrg : npc.org,
        loser: playerWins ? npc.org : playerOrg,
        day: now,
        until: r.coolUntil,
      };
    }
  } else {
    const winner = winnerId, loser = winnerId === d.a ? d.b : d.a;
    const wo = st.religion.orgs[winner] || (st.religion.orgs[winner] = { lv: 0, startedAt: null, chips: 0, wins: 0 });
    const woLv = wo.lv || 0;
    const woBefore = wo.chips || 0;
    const winDelta = Math.max(RIVALRY.duelChipFloor, woBefore * RIVALRY.duelChipRate) * duelStakeMult(woLv);
    wo.wins = (wo.wins || 0) + 1;
    wo.chips = woBefore + winDelta;
    const lo = st.religion.orgs[loser] || (st.religion.orgs[loser] = { lv: 0, startedAt: null, chips: 0, wins: 0 });
    const loLv = lo.lv || 0;
    const loBefore = lo.chips || 0;
    const lossDelta = Math.min(loBefore, Math.max(RIVALRY.duelChipFloor, loBefore * RIVALRY.duelChipRate) * duelStakeMult(loLv));
    lo.chips = Math.max(0, loBefore - lossDelta);
    const coolDays = duelCoolDays(loLv);
    lo._coolUntil = now + dutyCoolDays(loLv);
    r.coolUntil = now + coolDays;
    r.lastResult = { win: true, winner, loser, delta: winDelta, winDelta, lossDelta, day: now, until: r.coolUntil };
    const wn = orgName(winner);
    const ln = orgName(loser);
    const npcMsg = `对决！${wn} 压过 ${ln}——胜方获得 +${fmt(Math.round(winDelta))} 对抗值，败方损失 ${fmt(Math.round(lossDelta))} 对抗值并进入冷静期（${coolDays} 天）。`;
    chronFeed(npcMsg, '对决', { dirty: false });
    notify(npcMsg, 'good');
  }
  r.diff = 0;
  r.duel = null;
  save(S);
  dirty.religion = true;
}

// 拔河推进：按当前双方战力逐游戏天推动条，到 endDay 按条位置结算。
function advanceDuel(lineId, r, st) {
  const d = r.duel;
  const daysNow = dutyDays(st);
  if (!d || !Number.isFinite(d.startDay) || !Number.isFinite(d.endDay) || d.endDay <= d.startDay || !d.a || !d.b) {
    r.duel = null;
    return;
  }
  const [pa, pb] = duelPowers(lineId, d, st);
  const total = pa + pb;
  const pull = total > 0 ? (pa - pb) / total : 0; // -1..1，强者拉动拔河条
  const from = Math.max(d.startDay, Number.isFinite(d.lastDay) ? d.lastDay : d.startDay);
  const to = Math.min(d.endDay, daysNow);
  if (to > from) {
    d.pos = Math.max(-1, Math.min(1, (d.pos || 0) + pull * ((to - from) / RIVALRY.duelDays)));
    d.lastDay = to;
  }
  if (daysNow >= d.endDay) {
    finishDuel(lineId, r, st);
  }
}

// 手动发起对决：不满足条件时返回原因，不自动触发。
// v5.6.x：改为消耗 RIVALRY.duelDays 游戏天的拔河对决，胜负由进度条结算。
export function duelRivalry(lineId, st = S) {
  ensureBuildings(st);
  if (chapterNumOf(st) < 6) return { ok: false, reason: '需推进至第 6 章' };
  const line = st.religion.chron && st.religion.chron.lines && st.religion.chron.lines[lineId];
  if (!line) return { ok: false, reason: '该战线尚未开放' };
  const days = dutyDays(st);
  const r = st.religion.rivalry[lineId] || (st.religion.rivalry[lineId] = { diff: 0 });
  if (r.duel) return { ok: false, reason: `对决进行中 · 剩余 ${Math.max(1, duelDaysLeft(r, st))} 天` };
  if ((r.coolUntil || 0) > days) {
    const left = Math.max(1, Math.ceil((r.coolUntil || 0) - days));
    return { ok: false, reason: `冷静期中 · 剩余 ${left} 天` };
  }
  const d = Math.abs(r.diff || 0);
  if (d < RIVALRY.threshold) {
    return { ok: false, reason: `对抗值不足 · 还差 ${Math.ceil(RIVALRY.threshold - d)}` };
  }
  let kind, a, b;
  if (line.splitOrg) {
    const npc = npcOf(lineId, st);
    if (!npc) return { ok: false, reason: '对立组织尚未出现' };
    kind = 'split'; a = line.splitOrg; b = npc.org;
  } else {
    const orgs = orgsOfLine(lineId);
    if (orgs.length < 2) return { ok: false, reason: '本线尚无可对决的组织' };
    const va = powerOf(orgs[0], st);
    const vb = powerOf(orgs[1], st);
    if (va === 0 && vb === 0) return { ok: false, reason: '双方均无战力' };
    kind = 'line'; a = orgs[0]; b = orgs[1];
  }
  const now = days;
  r.diff = 0;
  r.lastResult = null;
  r.duel = {
    kind, a, b,
    startDay: now,
    endDay: now + RIVALRY.duelDays,
    lastDay: now,
    pos: (Math.random() * 2 - 1) * RIVALRY.duelJitter,
  };
  save(S);
  return { ok: true, started: true, a, b, endDay: r.duel.endDay, days: RIVALRY.duelDays };
}

// 对抗步进（§5.2）：ch6 起，线内差值累计；对决改为玩家手动触发（duelRivalry）。
export function stepRivalry(dt, st = S) {
  ensureBuildings(st);
  if (chapterNumOf(st) < 6) return;
  const daysNow = dutyDays(st);
  for (const lineId of Object.keys(DEFAULT_ORG_BY_LINE)) {
    const line = st.religion.chron && st.religion.chron.lines && st.religion.chron.lines[lineId];
    const rActive = st.religion.rivalry && st.religion.rivalry[lineId];
    if (rActive && rActive.duel) { advanceDuel(lineId, rActive, st); continue; }
    if (line && line.splitOrg) { stepNpcRivalry(lineId, line, dt, st); continue; }
    const orgs = orgsOfLine(lineId);
    if (orgs.length < 2) continue;
    const [a, b] = orgs;
    const chipsA = chipsOf(a, st);
    const chipsB = chipsOf(b, st);
    const va = powerOf(a, st);
    const vb = powerOf(b, st);
    if (va === 0 && vb === 0) continue;
    const r = st.religion.rivalry[lineId] || (st.religion.rivalry[lineId] = { diff: 0 });
    if ((r.coolUntil || 0) > daysNow) {
      r.diff = (r.diff || 0) - (r.diff || 0) * RIVALRY.decayPerDay * (dt / SEC_PER_DAY);
      continue;
    }
    if (r.lastResult) r.lastResult = null; // 冷静期结束，战果不再展示
    r.diff = (r.diff || 0) + (va - vb + (chipsA - chipsB) * 0.9) * (dt / SEC_PER_DAY);
    r.diff -= (r.diff || 0) * RIVALRY.decayPerDay * (dt / SEC_PER_DAY);
  }
}

// 推进实际价格：只消耗 FP，叠加分宗见证者折扣（UI 展示与结算同源）
export function campaignStepCost(step) {
  return Math.max(0, Math.round(stepCost(step) * (1 - petReligionStepDiscount(S))));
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
  if (!chainComplete(line, (def.relics || []).length)) return { ok: false, reason: '需先寻访本线残页' };
  if (line.stepTask) return { ok: false, reason: '本纪已有一拍在推进中' };
  const era = def.eras[line.eraIdx || 0];
  const step = era && (era.steps || []).find(st => st.id === stepId);
  if (!step) return { ok: false, reason: '未知战线步骤' };
  const dict = line.steps[era.id] || (line.steps[era.id] = {});
  if (dict[stepId] !== 'pending') return { ok: false, reason: '该拍已完成' };
  if (chapterNumOf(S) < step.chapter) return { ok: false, reason: `需推进至第 ${step.chapter} 章` };
  const cost = campaignStepCost(step); // 只消耗 FP（含分宗见证者折扣）
  if ((S.faith || 0) < cost) return { ok: false, reason: `FP 不足（需 ${fmt(cost)}，当前 ${fmt(S.faith || 0)}）` };
  const task = startTimed(S, stepDays(step));
  if (!task) return { ok: false, reason: '战线工期配置异常' };
  S.faith -= cost;
  spendRes('fp', cost); buyRes('fp');
  // v5.2.0：付 FP 只起任务，剧情在到点时由 completeStep 播报（不在升级块里塞时长文案）。
  line.stepTask = { eraId: era.id, stepId, ...task };
  save(S);
  dirty.religion = true;
  notify('', 'good', `⚔️ ${step.title}：推进中`);
  return { ok: true, days: task.durDays, remain: timedRemainDays(line.stepTask, S), text: fmtRemainDays(timedRemainDays(line.stepTask, S)) };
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
  for (const id of got) {
    const step = curEra && (curEra.steps || []).find(st => st.id === id);
    if (!step) continue;
    chronFeed(`已同步 · 回看「${step.title}」：${step.story}`, '战线');
  }
  // 同步后开下一纪（多纪推进；无下一纪=本线故事讲完一段，世界不关灯）
  const next = eraAfterSync(line, def.eras, chapterNumOf(S));
  if (next) {
    const reachable = chapterNumOf(S) >= (next.floorCh || 0);
    chronFeed(`「${next.name}」${reachable ? '现世——战线开拍' : `已排上日程——推进至第 ${next.floorCh} 章后开拍`}。`, '战线');
  }
  chronFeed(`封存环 · 一键同步完成（补发 ${got.length} 拍剧情）。已获进度与组织身份永久保留。`, '封存');
  save(S);
  dirty.religion = true;
  notify('', 'good', '⚔️ 封存环 · 同步完成'); // v5.0：手动点击不写日志，仅 toast
  return { ok: true, got };
}

// ===== v4.4.0 P2 宗教线程（占用型 EP→FP，设计稿 §4.1）=====
// 口径：驻扎线程 c.org 不产本职、退出智能分配；EP 从存量扣（流水）；产 0.02 FP/s × 阶数
// × 组织效率（P3 起组织升级放大）× 心境。欠 EP 8 游戏时宽限后死锁（停产+心境跌落）；
// 每组织可停供（不吃 EP 不产 FP）；叛离/召回进 5 游戏天冷静期（只许空闲）。

// 组织所属战线：默认指派反查；对抗分裂出的另一组织 P3 才接入。
export function orgLineOf(orgId) {
  // 覆盖全部 6 组织（含每线第二组织：日轮/月影/圣约堂——它们不在 DEFAULT_ORG_BY_LINE 里）
  const lineId = lineByOrg(orgId);
  return lineId ? FAITH_LINES.find(l => l.id === lineId) || null : null;
}

// v5.1.0-alpha 修复：宗室池只算「玩家当前路线可经营组织」的线程。
//   此前只按 c.org 过滤——分宗后另一路线被封存，那些线程在宗教/班组两侧都不再展示，
//   却仍留在 cultists 里持续吃 FP（用户实报「没有宗室线程还在扣 FP」）。判定统一走 orgChosen：
//   未分宗时等同「发源地已落成」旧口径，分宗后只认 splitOrg。
export function dutyPool(st = S) {
  return (st.cultists || []).filter(c => c.org && orgChosen(c.org, st));
}

// v4.6.28 朝圣者编制制：空闲线程门槛（idleCount/orgGateMet）随派驻制一并下线——
//   编制靠 EP 招募，与本职池彻底解耦。

export function orgSlots(orgId, st = S) {
  const o = st.religion && st.religion.orgs && st.religion.orgs[orgId];
  return ORG_SLOT_BASE + ORG_UPG_SLOT * ((o && o.lv) || 0); // 组织升级「宽殿」每级 +3（3/6/9/12）
}

// 组织效率（§5.1）：+10%/级
export function orgEfficiency(orgId) {
  const o = S.religion && S.religion.orgs && S.religion.orgs[orgId];
  return 1 + ORG_UPG_FP_EFF * ((o && o.lv) || 0);
}

// 残页寻访折扣（§5.1）：-5%/级，cap -15%
export function relicDiscount(orgId) {
  const o = S.religion && S.religion.orgs && S.religion.orgs[orgId];
  return Math.min(ORG_UPG_RELIC_DISCOUNT_CAP, ORG_UPG_RELIC_DISCOUNT * ((o && o.lv) || 0));
}

// 筹码获取倍率（§5.1）：+25%/级
export function chipMult(orgId) {
  const o = S.religion && S.religion.orgs && S.religion.orgs[orgId];
  // v4.6.66：发源地建筑「对抗筹码」属性并入投喂收益（每点 +10%）
  return 1 + ORG_UPG_CHIP_MULT * ((o && o.lv) || 0) + rallyChipsOf(orgId) * 0.10;
}

// 宗室线程 FP 耗速（每真实秒）。已停组织不吃 FP。v4.6.64：EP 耗速改 FP 耗速。
export function dutyFpDrainPerSec(st = S) {
  let s = 0;
  for (const c of dutyPool(st)) {
    if (S.religion && S.religion.duty && S.religion.duty.off[c.org]) continue;
    s += DUTY.fpDrainPerSec * dutyTierOf(c);
  }
  return s;
}

// 朝圣者招募价：300 × 1.35^编制数（组织冷静期 ×1.5）。
export function pilgrimCost(orgId, st = S) {
  const n = dutyPool(st).filter(c => c.org === orgId).length;
  const o = st.religion && st.religion.orgs && st.religion.orgs[orgId];
  const cool = o && o._coolUntil !== undefined && ((st.religion && st.religion.duty && st.religion.duty.days) || 0) < o._coolUntil;
  return Math.ceil(DUTY.recruitBase * Math.pow(DUTY.recruitGrowth, n) * (cool ? 1.5 : 1));
}

// v4.6.28 朝圣者招募（替代旧派驻）：FP 计价新建编制线程，与本职池解耦。
export function recruitPilgrim(orgId, st = S) {
  if (!religionUnlocked()) return { ok: false, reason: '未解锁' };
  const lineDef = orgLineOf(orgId);
  if (!lineDef) return { ok: false, reason: '该组织尚未开放' };
  ensureChron();
  if (!orgActive(orgId, st)) return { ok: false, reason: '发源地尚未落成——先营建组织的安身之所' };
  const dutyNow = S.religion && S.religion.duty;
  if (dutyNow && dutyNow.state === 'dead') return { ok: false, reason: '宗室断供——补足 FP 后再招募' };
  const o = st.religion && st.religion.orgs && st.religion.orgs[orgId];
  if (o && o._coolUntil !== undefined && ((dutyNow && dutyNow.days) || 0) < o._coolUntil) {
    return { ok: false, reason: '对决失利的阴霾未散——组织冷静几日再议' };
  }
  const n = dutyPool(st).filter(x => x.org === orgId).length;
  if (n >= orgSlots(orgId, st)) return { ok: false, reason: '组织编制已满（扩充组织可加席）' };
  const cost = pilgrimCost(orgId, st);
  // v4.6.66（用户 12-05 第 1 条）：招募改 FP 消耗——宗室整条经济（招募/运行/投喂）统一走 FP，
  //   不再让玩家为「EP 买人、FP 养人」两套资源来回切换。
  if ((S.faith || 0) < cost) return { ok: false, reason: `FP 不足（需 ${fmt(cost)}，当前 ${fmt(S.faith || 0)}）` };
  S.faith -= cost; spendRes('fp', cost); buyRes('fp');
  // 名字池独立于班组（香客气质），id 与普通线程同构
  const PILGRIM_NAMES = ['香客','巡礼者','提灯人','执烛者','诵经者','守夜人','远行者','叩门者','持杖者','望乡人'];
  const name = PILGRIM_NAMES[Math.floor(Math.random() * PILGRIM_NAMES.length)] + '·' + (Math.floor(Math.random() * 90) + 10);
  const newcomer = {
    id: Date.now() + Math.random(),
    name,
    profession: null,          // 朝圣者不履职守（无岗位绑定语义）
    level: 1, xp: 0,
    leader: false, boundTo: null,
    output: DUTY.pilgrimOutput, // 执行者档 → tier 2
    mood: '正常',
    moodTimer: 30 + Math.random() * 60,
    hiredAt: Date.now(),
    earned: 0,
    org: orgId,                // 编制标记（班组页按此过滤）
  };
  st.cultists.push(newcomer);
  save(S);
  return { ok: true, cost };
}

// 朝圣者离编（解散）：直接移除，无线程级冷静期；对决败方的组织级冷静期在 duelRivalry 落账。
export function disbandPilgrim(threadId, st = S) {
  const idx = (st.cultists || []).findIndex(x => x.id === threadId && x.org);
  if (idx < 0) return { ok: false, reason: '未在编制中' };
  st.cultists.splice(idx, 1);
  save(S);
  dirty.religion = true;
  return { ok: true };
}

// per-tick：在线游戏天累计 → FP 扣账/欠账状态机 → 忠诚度产出。
// v4.6.64（用户 12-05 拍板）：宗室线程只消耗 FP，产忠诚度（投喂筹码的唯一来源）。
export function stepDuty(dt, st = S) {
  const duty = S.religion && S.religion.duty;
  if (!duty) return;
  duty.days += dt / SEC_PER_DAY;
  const pool = dutyPool(st);
  if (pool.length === 0) { duty.state = 'ok'; duty.debtGh = 0; duty.supplyDays = 0; return; }

  const gdt = dt / SEC_PER_GAMEHOUR;
  const rateFp = dutyFpDrainPerSec(st);     // 每真实秒 FP 消耗
  const fpNow = S.faith || 0;

  if (duty.state !== 'dead') {
    // 只扣吃得下的部分；扣不动即视为断供，进入宽限计时
    const take = Math.min(fpNow, rateFp * dt);
    if (take > 0) { S.faith -= take; spendRes('fp', take); buyRes('fp'); }
  }

  const fullLine = rateFp * DUTY.warnGh * SEC_PER_GAMEHOUR;      // 满供线
  const recoverLine = rateFp * DUTY.recoverGh * SEC_PER_GAMEHOUR; // 恢复线

  if (duty.state === 'dead') {
    if (fpNow >= recoverLine) {
      duty.state = 'ok';
      duty.debtGh = 0;
      for (const c of pool) c.mood = '正常'; // 恢复即复位：不再滞留死锁 0.4× 产出等随机游走
      chronFeed('宗室运行恢复——线程重新点亮。', '线程');
      notify('[宗教] 宗室运行恢复', 'good', '🧵 宗室');
    }
  } else if (fpNow < fullLine) {
    duty.debtGh = (duty.debtGh || 0) + gdt;
    if (duty.debtGh >= DUTY.debtGraceGh) {
      duty.state = 'dead';
      duty.debtGh = 0;
      for (const c of pool) c.mood = '死锁';
      chronFeed('宗室断供——线程停产（FP 补足自动恢复）。', '线程');
      notify('[宗教] 宗室断供，线程停产', 'warn', '🧵 宗室');
    }
  } else {
    duty.debtGh = 0;
  }

  // v4.4.0 P2c：连续供给天数（运行中累计；断供/全停清零）——心境概率驱动源（拍板④）
  const activeN = pool.filter(c => !duty.off[c.org]).length;
  if (duty.state === 'ok' && activeN > 0) duty.supplyDays = (duty.supplyDays || 0) + dt / SEC_PER_DAY;
  else duty.supplyDays = 0;

  // 忠诚度产出：运行中（ok 且未停供）才产；断供全停。
  if (duty.state !== 'dead') {
    for (const c of pool) {
      if (duty.off[c.org]) continue;
      const o = st.religion.orgs[c.org] || (st.religion.orgs[c.org] = { lv: 0, startedAt: null, chips: 0, wins: 0, loyalty: 0 });
      o.loyalty = (o.loyalty || 0) + loyaltyPerSecOf(c) * dt;
    }
  }
}

// v4.6.65（用户 12-05）：单线程忠诚产出速率（/真实秒）——UI 卡面与 stepDuty 同源，避免两套口径。
// v4.6.66（用户 12-05 第 4 条）：团结度加成效——发源地建筑此前只在对决战力里生效、前期零收益；
//   现每点团结 +1% 忠诚产出，让建筑在无对决的编年史阶段也有可感知收益。
export function loyaltyPerSecOf(c, st = S) {
  const o = st.religion && st.religion.orgs && st.religion.orgs[c.org];
  const lv = (o && o.lv) || 0;
  const unityBonus = 1 + unityOf(c.org, st) * UNITY_LOYALTY_PER_POINT;
  const lineId = lineByOrg(c.org);
  const coreBonus = lineId ? coreLoyalBonus(lineId, st) : 0; // v4.8.7：斋堂/圣坛/祭所
  return DUTY.loyaltyPerSec * dutyTierOf(c) * (1 + ORG_UPG_FP_EFF * lv) * moodMultFor(c) * unityBonus * (1 + coreBonus);
}

// ===== v4.4.0 P4：大世界 FP 产线（§六）——分支乘区退役后的可持续补偿口 =====
// 世界侧设施（挂宗教面板 FP 经济区），运行时不耗 EP（一次性 EP 购建）；解锁门在宗教侧（显形线数+组织发展度）。
// v4.6.28 拍板（用户：大世界玩法 EP 曲线调整）——购建成本对照主线 EP 规模重校（AI 实测锚点：
//   ch11 chEp≈8e17 / ch13≈4e19 / ch15≈5.6e19 / ch17≈1e21）。定位=宗教玩家的 EP 大出口：
//   首购约占对应章 EP 累积的 25~40%，成长曲线让高等级成为长线目标。
export const WORLD_PRODUCERS = [
  { id: 'workshop', icon: '⚒️', name: '修道工坊', desc: '各战线信众的工坊网络，为世界侧稳定锻造信仰。',
    // v4.6.28 review 降价：3e17=ch11 存量 12 倍买不起 → 1e17（=4×存量，ch11 后半可达成）
    needLines: 1, needOrgAny: true, needOrgAll: false, rate: 0.05, cap: 25, base: 1e17, growth: 1.85 },
  { id: 'holysee', icon: '⛪', name: '圣座', desc: '两线信众共尊的圣座，把信仰锻造抬上新台阶。',
    needLines: 2, needOrgAll: true, rate: 0.15, cap: 25, base: 7e18, growth: 2.15 },
  { id: 'holycity', icon: '🌆', name: '万线圣城', desc: '三线交汇处拔地而起的圣城——信仰锻造的终点形态。',
    needLines: 3, needOrgAll: false, rate: 0.5, cap: 25, base: 5e19, growth: 2.25 },
];

function worldRec(id, st = S) {
  return (st.religion && st.religion.world && st.religion.world[id]) || 0;
}

function visibleGateMetCount(st = S) {
  return FAITH_LINES.filter(l => l.ready && st.religion && st.religion.chron && st.religion.chron.lines[l.id] && st.religion.chron.lines[l.id].gateMet).length;
}

export function worldUnlocked(id, st = S) {
  const def = WORLD_PRODUCERS.find(w => w.id === id);
  if (!def) return false;
  if (visibleGateMetCount(st) < def.needLines) return false;
  if (def.needOrgAny) {
    // 「任一组织建成」：任意一条显形线的发源地落成即可
    const anyBuilt = FAITH_LINES.some(l => {
      const rec = st.religion && st.religion.chron && st.religion.chron.lines[l.id];
      return l.ready && rec && rec.gateMet && orgsOfLine(l.id).some(o => orgLive(o, st));
    });
    if (!anyBuilt) return false;
  }
  if (def.needOrgAll) {
    // 「对应组织建成」：每条已显形线的发源地都已落成
    for (const l of FAITH_LINES) {
      const rec = st.religion && st.religion.chron && st.religion.chron.lines[l.id];
      if (!l.ready || !rec || !rec.gateMet) continue;
      const built = orgsOfLine(l.id).some(o => orgLive(o, st));
      if (!built) return false;
    }
  }
  return true;
}

export function worldCost(id, st = S) {
  const def = WORLD_PRODUCERS.find(w => w.id === id);
  if (!def) return null;
  const lv = worldRec(id, st);
  return Math.round(def.base * Math.pow(def.growth, lv));
}

export function buyWorldProducer(id, st = S) {
  if (!religionUnlocked()) return { ok: false, reason: '未解锁' };
  const def = WORLD_PRODUCERS.find(w => w.id === id);
  if (!def) return { ok: false, reason: '未知设施' };
  if (!worldUnlocked(id, st)) return { ok: false, reason: '信仰版图尚不足以支撑此设施' };
  if (worldRec(id, st) >= def.cap) return { ok: false, reason: '已到规模上限' };
  const cost = worldCost(id, st);
  if ((S.ep || 0) < cost) return { ok: false, reason: `EP 不足（需 ${fmt(cost)}）` };
  S.ep -= cost;
  spendRes('ep', cost); buyRes('ep');
  st.religion.world = st.religion.world || {};
  st.religion.world[id] = (st.religion.world[id] || 0) + 1;
  save(S); dirty.religion = true;
  chronFeed(`${def.icon} ${def.name} 扩建至 ${st.religion.world[id]} 座——世界侧信仰锻造 +${(def.rate * st.religion.world[id]).toFixed(2)} FP/s`, '设施');
  if (notifyFn) notifyFn('', 'good', '⚙️ 大世界设施'); // v5.0：手动点击不写日志，仅 toast
  return { ok: true, level: st.religion.world[id] };
}

// 产线总产出（基础率）；乘区与圣所同链（无 EP 消耗——一次性购建的世界设施）。
export function worldRate(st = S) {
  let rate = 0;
  for (const def of WORLD_PRODUCERS) rate += def.rate * worldRec(def.id, st);
  return rate;
}

// 每帧产线产出（独立于圣所转化器：不耗 EP、不受圣所开关影响、满仓自然停）。
export function stepWorld(dt, st = S) {
  if (!religionUnlocked()) return;
  const r = worldRate(st);
  if (r <= 0) return;
  let mult = faithTechMult() * (1 + 0.5 * (echoLv('echo_faith') || 0));
  mult *= policyMult('faith');
  mult *= secretSanctumFactor('star_hall');
  mult *= researchMult('faith');
  mult *= leaderGlobalMult();
  const cap = faithCap();
  if ((S.faith || 0) >= cap - 1e-9) return;
  const _bf = S.faith || 0;
  S.faith = Math.min(cap, _bf + r * dt * mult);
  gainRes('fp', Math.max(0, S.faith - _bf));
  // 置脏节流（review 🟡，v4.6.28 二次修订）：整帧置脏会让宗教面板逐帧全量重建；
  //   FP 跨整数置脏 + 1s 强制心跳（AI 的 UI 轮询依赖面板重渲，纯整数粒度在低产速时会饿死轮询——
  //   实测 ch6 从 483 涨到 528 的元凶）。1s 心跳 = 重渲频率上限 1Hz，仍比 60fps 省 60 倍。
  const now = Date.now();
  if ((S.faith | 0) !== (_worldLastFaithInt | 0) || now - _worldLastDirtyAt > 1000) {
    _worldLastFaithInt = S.faith | 0; _worldLastDirtyAt = now; dirty.religion = true;
  }
}

let _worldLastFaithInt = -1;
let _worldLastDirtyAt = 0;

// ===== v4.4.0 P4：回忆门槛（§七）——重推已玩/被跳过纪的权限 =====
// 该线驻扎线程的 FP 耗率（回忆成本按「发展越高回忆越贵」计——无发展线按显形门槛保底）。
export function dutyFpPerSec(lineId, st = S) {
  const pool = dutyPool(st).filter(c => orgLineOf2(c.org, st) === lineId);
  let s = 0;
  for (const c of pool) {
    const duty = st.religion && st.religion.duty;
    if (duty && duty.off[c.org]) continue;
    s += DUTY.fpPerSec * dutyTierOf(c) * orgEfficiency(c.org);
  }
  return s;
}

// 兼容层：orgLineOf 依赖 FAITH_LINES 查找，这里直接用建筑表反查线 id（避免二次包装差异）。
function orgLineOf2(orgId, st = S) {
  if (!orgId) return null;
  const def = FAITH_LINES.find(l => l.ready && (DEFAULT_ORG_BY_LINE[l.id] === orgId || orgsOfLine(l.id).includes(orgId)));
  return def ? def.id : null;
}

export function recapCost(lineId, st = S) {
  const def = FAITH_LINES.find(l => l.id === lineId);
  if (!def) return null;
  const perSec = Math.max(dutyFpPerSec(lineId, st), def.gateRate || RELIC_FP_GATE);
  return Math.ceil(RECAP_DAYS * 365 * perSec);
}

// 回忆线程门槛：朝圣者编制 ≥ ceil(组织槽位/2)（§七；UI 不显示数值）。
export function recapThreadGate(lineId, st = S) {
  const def = FAITH_LINES.find(l => l.id === lineId);
  const mainOrg = def && def.ready ? (DEFAULT_ORG_BY_LINE[lineId] || (orgsOfLine(lineId)[0])) : null;
  return Math.ceil(orgSlots(mainOrg, st) / 2); // 朝圣者编制的一半（lv0=2、lv3 起 5+）
}

// 回忆：把「跳过的纪（过去纪 steps 有 pending）」或「玩完的当前纪（eraState synced）」重开为可推进态。
// 剧情按 claimed 首通登记不重发；转生重玩=回看剧情+重开驻扎/寻访。
export function recapEra(lineId, eraIdx = null, st = S) {
  if (!religionUnlocked()) return { ok: false, reason: '未解锁' };
  const def = FAITH_LINES.find(l => l.id === lineId);
  if (!def || !def.ready || !def.eras) return { ok: false, reason: '该战线尚未开放' };
  const chron = ensureChron();
  const line = chron.lines[lineId];
  if (!line || !line.gateMet) return { ok: false, reason: '残页尚未显形' };
  if (chapterNumOf(S) < (def.gateChapter || 0)) return { ok: false, reason: '该战线尚未显现' };
  if (dutyPool(st).length < recapThreadGate(lineId, st)) return { ok: false, reason: '编制不足——先招募些朝圣者' };
  const cost = recapCost(lineId, st);
  if ((S.faith || 0) < cost) return { ok: false, reason: `FP 不足（需 ${fmt(cost)}）` };

  let target = eraIdx;
  let isCurSynced = false;
  if (target == null) {
    // 默认：重开已同步的当前纪（末纪玩完后的回忆入口）
    if (line.eraState !== 'synced') return { ok: false, reason: '该纪仍在推进中' };
    target = line.eraIdx || 0;
    isCurSynced = true;
  } else {
    if (eraIdx >= (line.eraIdx || 0)) return { ok: false, reason: '只能回忆已跳过的纪' };
    if (eraIdx < 0 || eraIdx >= def.eras.length) return { ok: false, reason: '未知纪' };
  }
  const era = def.eras[target];
  const dict = line.steps[era.id] || (line.steps[era.id] = {});
  if (!isCurSynced && !Object.values(dict).some(v => v === 'pending')) {
    return { ok: false, reason: '该纪已经玩过（回看即可）' };
  }

  S.faith -= cost;
  spendRes('fp', cost); buyRes('fp');
  line.eraIdx = target;
  line.eraState = chapterNumOf(S) >= (era.floorCh || 0) ? 'active' : 'dormant';
  for (const st2 of (era.steps || [])) dict[st2.id] = 'pending';
  line.stepTask = null; // 回忆重开：上一纪未跑完的推进任务作废（不跨纪串账）
  chronFeed(`回忆 ·「${era.name}」重开——旧事重演，从头再走一遍`,'斋志');
  save(S); dirty.religion = true;
  if (notifyFn) notifyFn('', 'good', '📖 斋志'); // v5.0：手动点击不写日志，仅 toast
  return { ok: true };
}
