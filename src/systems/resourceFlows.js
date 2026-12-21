// v3.8.0 声明层：全部「资源随时间流动」的玩法管道。
//
// 本文件只做声明，不持有调度逻辑（调度在 core/flowEngine.js），也不碰 DOM
// （日志 / 提示 / 触手动画统一走 ctx 注入，因此纯 Node 可直接单测每条流）。
//
// 阶段与 main.js tick() 的四个执行点一一对应，顺序与 v3.7.5 原实现逐字保持一致：
//   EP_PRODUCE  EP 主产出（必须先跑，后续流都读这一帧的余额）
//   EP_AUX      触手自动点击 → 懒惰态 → 灵感工坊蒸馏（RP 满仓即停）
//   PRODUCERS   升级卡被动产出 RP / PT / FP
//   CONVERTERS  PT 孵化（满仓即停）→ 星际燃料 → 出战异兽维持（耗粮食）
// 中间夹着的薪资 / 线程 / 宗教 / 深潜 / 集市等模块 tick 仍留在主循环原位，
// 这样「先产出、再扣费、后结算」的顺序完全不变，重构不引入任何数值漂移。
//
// 新增玩法若要影响资源，只需在 core 注册修饰器并给流声明 modKey —— 不必改这里、也不必改主循环。
import { registerFlow, flowMultiplier, registerModifier, bookFlow, FLOW_PHASES as P } from '../core/flowEngine.js';
import { BALANCE, hatchCfgFor } from '../data/balance.js';
import { UPGRADES } from '../data/upgrades.js';
import {
  computeCps, epStorageCap, addEp, addRp, addPt, settleEpFlow, clickMult, isLazy,
  hasTech, rpCap, rpProdPerSec, ptCap, researchMult, gainRes, spendRes,
} from '../modules/economy.js';
import { converterEnabled, converterThreadBoost, leaderGlobalMult } from '../modules/threadBinding.js';
import { faithCap } from '../data/religions.js';
import { petEatingUpkeepPerSec, petStarving } from '../modules/pets.js';

const { EP_PRODUCE, EP_AUX, PRODUCERS, CONVERTERS } = P;

// 5.3 章节门：EP/RP 的 5 游戏天滑动平均（EMA）。1 游戏天 = 600 秒（core/time.js）。
const RATE_WINDOW_SEC = 5 * 600;
function updateRateEma(S, key, target, dt) {
  if (!(dt > 0)) return;
  const alpha = 1 - Math.exp(-dt / RATE_WINDOW_SEC);
  const prev = Number(S[key]) || 0;
  S[key] = prev + alpha * ((Number(target) || 0) - prev);
}
/** 5.3 游戏时钟：只有主循环运行时推进；暂停 / 离线期间冻结。 */
function tickGameClock(S, dt) {
  if (!(dt > 0)) return;
  if (!Number.isFinite(Number(S.gameMs)) || !(Number(S.gameMs) > 0)) S.gameMs = Date.now();
  S.gameMs += dt * 1000;
}

// ========== v4.6.25 反馈③：帧内资源流水账 ==========
// 目标：一帧内对同一资源的多次增 / 扣不再各自立即结算，而是先记入流水，
// 帧尾（SETTLE 阶段）一次性按净值结算：余额一次增/减、统计一次记账。
// 好处：①玩家看到的是净变化，不再有「+X → -Y → +X」锯齿；
//       ②消费类任务（限时内消耗 EP 等）按净消耗计，不再把「先加后扣」重复计数；
//       ③余额写入从 O(流数) 降到 O(资源数)。
// 兼容：未走流水的直改（事件奖励、购买、离线结算等离散动作）仍即时生效；
//       ledgerAdd/ledgerTake 只由 resourceFlows 内的「随时间流动」管道调用。
// 流水账内核在 core/flowEngine.js（v4.6.25 反馈③）；这里 re-export 供旧调用点兼容。
import { ledgerAdd, ledgerTake, ledgerPeek, settleLedger, ledgerFlush } from '../core/flowEngine.js';
export { ledgerAdd, ledgerTake, ledgerPeek, settleLedger, ledgerFlush };
// 把一帧的流水真正落到状态上（余额 / 统计 / 任务累加器，一次完成）。
// EP 先结算真实消费，再把这一帧的总产出入账；不得先扣 grossOut 又加 net，
// 否则消费会被扣两次（grossOut + (grossIn - grossOut)）。
export function settleResources(S, dt) {
  for (const { key, grossIn, grossOut } of settleLedger()) {
    if (key === 'ep') {
      // 收入与消费均已在账本聚合；唯一的余额落点在 settleEpFlow，杜绝帧内先加后扣。
      const settled = settleEpFlow(grossIn, grossOut, S);
      if (settled.spent > 0) bookFlow('ep', 'out', settled.spent);
    } else if (key === 'rp') {
      const net = grossIn - grossOut;
      if (net >= 0) addRp(net, S);
      else { const take = Math.min(-net, S.rp || 0); S.rp -= take; if (take > 0) spendRes('rp', take, S); }
    } else if (key === 'pt') {
      const net = grossIn - grossOut;
      if (net >= 0) addPt(net, S);
      else { const take = Math.min(-net, S.pt || 0); S.pt -= take; if (take > 0) spendRes('pt', take, S); }
    }
  }
}
// 每帧末调用（由 main 的 tick 在 flows 跑完后触发）
export function registerSettleFlow() {
  registerFlow({ id: 'ledger:settle', phase: CONVERTERS, order: 9999, resource: 'all',
    run({ S }) { settleResources(S); return null; } });
}

// v4.3.25 反馈④：领导加成改为**全局**产出加成——RP / PT 的声明式流统一挂修饰器。
//   EP 已由 economy.globalMult 内乘 leaderGlobalMult；这里补齐 RP/PT，避免「只有 EP 吃加成」。
//   修饰器在流内读取 leaderGlobalMult()，领导升级后下一帧即生效，无需重建流。
registerModifier('rp', (mult) => mult * leaderGlobalMult());
registerModifier('pt', (mult) => mult * leaderGlobalMult());

// ========== ① EP 主产出 ==========
// 挂机产出走「先加后截」：S.ep 先全额入账，溢出由 tickCorruption 累积腐化并截断到上限；
// 统计口径（runEarned / allTimeEp / earnedFull）一律取钳后 credited，与 addEp() 一致。
registerFlow({
  id: 'ep:main', phase: EP_PRODUCE, order: 10, resource: 'ep',
  run({ S, dt }) {
    // v4.6.25 反馈③：批处理结算——产出先记入流水，不再立刻落账。
    //   同一帧内后续扣费流（蒸馏 / 孵化 / 维持）直接从流水扣，帧尾一次性按
    //   「净增量 / 净消耗」结算余额与统计。这样玩家看到的是「这一帧净赚多少」，
    //   而不是「加一点 → 扣一点 → 加一点」的锯齿；消费类任务（spend EP）也只按净消耗记账。
    const cps = computeCps();
    tickGameClock(S, dt);
    updateRateEma(S, '_epRate5d', cps, dt);
    updateRateEma(S, '_rpRate5d', rpProdPerSec(S), dt);
    const gain = cps * dt;
    ledgerAdd('ep', gain);
    return { resource: 'ep', produced: gain, gross: gain, deferred: true };
  },
});

// ========== ② 触手协议：每 60 秒自动点击一次 ==========
registerFlow({
  id: 'ep:tentacle', phase: EP_AUX, order: 10, resource: 'ep',
  run({ S, dt, log, tentacleTap }) {
    if (!S.tech || S.tech.tentacle_protocol !== true) return;
    S._tentacleTimer = (S._tentacleTimer || 0) + dt;
    if (S._tentacleTimer < 60) return;
    S._tentacleTimer -= 60;
    const tap = clickMult();
    if (tap <= 0) return;
    const gained = addEp(tap); // 一次性入账走 addEp（不计 earnedFull，与 v3.7.5 口径一致）
    if (log) log('触手轻点工作台', 'good');
    if (typeof tentacleTap === 'function') tentacleTap();
    return { resource: 'ep', produced: gained };
  },
});

// ========== ③ 线程懒惰态计时（对称缓冲，不含资源结算） ==========
// v4.1.0 反馈④：lazySince/lazyLowSince 统一 Date.now() 时间基——此前这里写 ctx.now
//   （tick 调度传 performance.now() 基，页面毫秒数 ~1e5），而 isLazy()（economy.js）与
//   怠工时长显示（main.js）用 Date.now()（Unix 基 ~1.7e12）做差 → 差值 ≈ 17 亿秒，
//   且 isLazy 恒 true（跳过 60s 缓冲立即惩罚）。以 Date.now() 为唯一真源（测试 v271 fakeClock 口径一致）。
registerFlow({
  id: 'ep:lazy', phase: EP_AUX, order: 20,
  run({ S }) {
    const capNow = epStorageCap();
    const lazyAfterMs = (BALANCE.lazy?.afterSec || 60) * 1000;
    const now = Date.now(); // v4.1.0：与 isLazy()/显示层同基（不再用 ctx.now 的 rAF 基）
    if (isLazy()) {
      if (S.ep <= 0) { S.lazySince = null; S.lazyLowSince = null; }
      else if (S.ep < capNow * 0.98) {
        // v4.1.1：旧档 rAF 基脏值（<1e12）视为未计时，重新起算，避免差值≈17 亿秒瞬间误解除
        if (!(S.lazyLowSince > 1e12)) S.lazyLowSince = null;
        if (!S.lazyLowSince) S.lazyLowSince = now;
        if (now - S.lazyLowSince >= lazyAfterMs) S.lazySince = null;
      } else S.lazyLowSince = null;
    } else if (S.ep >= capNow * 0.98) {
      if (!S.lazySince) S.lazySince = now;
      S.lazyLowSince = null;
    } else {
      S.lazySince = null; S.lazyLowSince = null;
    }
  },
});

// ========== ④ 灵感工坊蒸馏（EP → RP，满仓即停） ==========
// modKey 'rp'：编排策略的「研究优先」等倍率在此统一生效。
registerFlow({
  id: 'rp:atrium', phase: EP_AUX, order: 30, modKey: 'rp', resource: 'rp',
  run({ S, dt }) {
    const atriumN = (S.upgrades && S.upgrades.atrium) || 0;
    const atriumOn = converterEnabled('atrium');
    const atriumRpFull = (S.rp || 0) >= rpCap();
    // v4.6.52 反馈①：欠供语义——早退不再是欠供（停机≠缺料），_atriumStalled 只由「扣不足额」写入
    if (atriumN <= 0 || !atriumOn || atriumRpFull) { S._atriumStalled = false; return; }
    const mult = flowMultiplier('rp', { S, dt });

    // v4.3.8 BUGFIX：EP 扣费补 ×n² 对齐 v3.12.13 反馈⑫ 设计口径——
    //   economy.atriumDrainPerSec（顶栏消耗）早已是 150×n²，本结算仍 150×n 线性，
    //   4 级工坊实扣 600/s 而顶栏显示 2400/s（虚高 1800/s），用户存档实测
    //   净流真实 +1549/s 被误报为 -256/s（「产出<消耗」红色❗假告警）。
    //   RP 产出保持 ×n 线性（设计即「消耗增长快于产出」），与 EP 扣费解耦。
    // v4.6.52 反馈①：欠供语义——按可动用资金足额扣款；扣不足额 → 本帧 RP 产出 0，
    //   扣到的部分仍被需求吸收（pay affordable, produce 0）。余额恒被需求钉 0，
    //   欠供/恢复由速率比较唯一决定（无阈值无锁存），玩家操作下一帧生效，绝不横跳。
    //   （旧「按 used/epNeed 比例折算 RP」在此退役——那正是欠供反复横跳的根源。）
    const epNeed = (BALANCE.atrium.epRate || 150) * atriumN * atriumN * dt;
    const used = Math.min(S.ep + Math.max(0, ledgerPeek('ep')), epNeed);
    ledgerTake('ep', used);
    const funded = epNeed <= 0 || used >= epNeed - 1e-9;
    S._atriumStalled = !funded; // 资源气泡定性标注「EP 不足，暂停」（不给缺口数字）
    // v5.0 反馈：删除「效率递增」折算——RP 产出只受工坊级数/班组/职级与流修饰器影响。
    //   v4.6.52：EP 不足整轮需求时 scale=0（停产），足额时恒 1（不再按比例折算）。
    const scale = funded ? 1 : 0;
    const rpGain = rpProdPerSec() * dt * mult * scale;
    const before = S.rp || 0;
    addRp(rpGain);
    bookFlow('ep', 'out', used); // 实际 spendRes 记账在帧尾 settleResources 统一做
    return { resource: 'rp', produced: (S.rp || 0) - before, epCost: used };
  },
});

// ========== ⑤ 升级卡被动产出（数据驱动，替代主循环里的 if 链） ==========
registerFlow({
  id: 'upgrades:produces', phase: PRODUCERS, order: 10,
  run({ S, dt, log }) {
    let rpIn = 0, ptIn = 0, faithIn = 0;
    const rpMult = flowMultiplier('rp', { S, dt });
    const ptMult = flowMultiplier('pt', { S, dt });
    for (const u of UPGRADES) {
      if (!u.produces) continue;
      const n = S.upgrades[u.id] || 0;
      if (n === 0) continue;
      const p = u.produces;
      if (p.type === 'rp') {
        const before = S.rp || 0;
        addRp(p.rate * n * dt * rpMult);
        rpIn += (S.rp || 0) - before;
      } else if (p.type === 'pt') {
        const before = S.pt || 0;
        addPt(p.rate * n * dt * ptMult);
        ptIn += (S.pt || 0) - before;
      } else if (p.type === 'fa_chance') {
        if (Math.random() < p.rate * n * dt) {
          const beforeF = S.faith || 0;
          S.faith = Math.min(faithCap(), beforeF + 1); // v4.4.0：钳帽（溢出帧短暂 +1 修复）
          const gotF = S.faith - beforeF;
          if (gotF > 0) gainRes('fp', gotF);
          faithIn += gotF;
          if (log) log('神龛显灵：+1 FP', 'good');
        }
      }
    }
    bookFlow('pt', 'in', ptIn);
    bookFlow('faith', 'in', faithIn);
    return { resource: 'rp', produced: rpIn, ptProduced: ptIn, fpProduced: faithIn };
  },
});

// ========== ⑥ PT 孵化（EP → PT，满仓即停；维持已改耗粮食） ==========
// modKey 'pt'：编排倍率作用于孵化汇率（EP 消耗随之按剩余容量折算，不白烧 EP）。
// v4.6.23 反馈（用户存档实测）：旧「满仓涓流（每 5s -5万 EP）+ 连续孵化」双态在满仓边界
//   反复横跳——出战异兽维持持续抽走 PT，ptRoom 高频穿越 0↔1，顶栏消耗 886↔20215 每秒跳变，
//   且涓流在 addPt 上限截断后变成「-5万 EP 换 0 PT」的纯浪费。改为：
//   ① room≤1 时按「维持节奏」补量（恰好补出战异兽本帧维持消耗折算的 EP，连续不断流）；
//     room>1（刚腾出大块空间，如关蒸馏/异兽升级）才全速补量；
//   ② 顶栏显示用 EMA 平滑的实际扣款均值（S._hatchEma，~0.5s 收敛），与真实扣款一致。
//   效果：PT 顶在满仓附近时孵化呈「匀速维持」（≈异兽维持 EP 折算率），不再脉冲+停摆交替。
registerFlow({
  id: 'pt:hatch', phase: CONVERTERS, order: 10, modKey: 'pt', resource: 'pt',
  run({ S, dt }) {
    if (S.ptAutoHatch !== true || S.ptDistillOn !== true) {
      S._hatchEma = (S._hatchEma || 0) * Math.max(0, 1 - 2 * dt); // 关闭后平滑归零
      S._hatchStalled = false; // v4.6.52：停机≠欠供
      return;
    }
    const hatchLv = S.ptHatchLv || 1;
    const hatchCfg = hatchCfgFor(S.chapter); // v5.2.0：按本章节奏折算，早期章节不再永久欠供
    const ptRoom = Math.max(0, ptCap() - (S.pt || 0));

    if (ptRoom < 0.02) { // 已贴满仓：无空间可填，暂停（等异兽维持腾位），EMA 平滑回落
      S._hatchEma = (S._hatchEma || 0) * Math.max(0, 1 - 2 * dt);
      S._hatchStalled = false; // v4.6.52：满仓停机≠欠供
      return;
    }
    const ptMult = flowMultiplier('pt', { S, dt });
    const boost = converterThreadBoost('hatch');
    const need = hatchCfg.epPerSec * hatchLv * boost * dt;
    const rate = (1 / Math.max(hatchCfg.epPerPt, 1)) * ptMult;
    // v4.6.28：维持改耗「粮食」（乐园购买）后，PT 只在玩家主动买粮/零食时离散扣减，
    //   孵化不再被维持牵着连续跑——回填节奏退化为 min(need, 余量折算)，无涓流无横跳。
    //   （更早的「room≥1 全速脉冲 + <1 停摆」与 v4.6.23 的维持比例节奏均已退役。）
    const paceEp = Math.min(need, ptRoom / Math.max(rate, 1e-12));
    // v4.6.52 反馈①：欠供语义——按可动用资金足额扣款；扣不足额 → 本帧 PT 产出 0，
    //   扣到的部分仍被需求吸收（pay affordable, produce 0），余额恒被需求钉 0 无横跳；
    //   旧「按 take 比例产 PT」正是欠供边界反复横跳的根源，在此退役。
    const take = Math.min(paceEp, S.ep + Math.max(0, ledgerPeek('ep')));
    const funded = paceEp <= 0 || take >= paceEp - 1e-9;
    S._hatchStalled = !funded; // 资源气泡/孵化行定性标注「EP 不足，暂停」（不给缺口数字）
    ledgerTake('ep', take);
    const before = S.pt || 0;
    if (funded) addPt(take * rate); // v3.10.2 ④：与 RP 同口径，统一走带上限钳制的入口
    bookFlow('ep', 'out', take); // spendRes 帧尾统一记账
    // EMA 平滑实际扣款（10Hz 帧率下 α≈0.23）：既反映真实扣款，又不随单帧折量抖动。
    //   （欠供时顶栏改报名义务率，见 economy.hatchDrainPerSec 的 _hatchStalled 分支。）
    const inst = take / Math.max(dt, 1e-6);
    S._hatchEma = (S._hatchEma || 0) + (inst - (S._hatchEma || 0)) * Math.min(1, 3 * dt);
    return { resource: 'pt', produced: (S.pt || 0) - before, epCost: take };
  },
});

// ========== ⑦ 星际燃料燃烧 ==========
registerFlow({
  id: 'fuel:burn', phase: CONVERTERS, order: 20, resource: 'starCps',
  run({ S, dt, log }) {
    if (!S.fuelMode) return;
    const burn = 2 * dt;
    if ((S.starCps || 0) >= burn) {
      S.starCps -= burn;
      return { resource: 'starCps', consumed: burn };
    }
    S.starCps = 0;
    S.fuelMode = false;
    if (log) log('星际燃料耗尽：燃料模式已熄火（星际产出加速失效）', 'warn');
  },
});

// ========== ⑧ 出战异兽 PT 维持 + 休战/复出战过渡 ==========
registerFlow({
  id: 'pt:upkeep', phase: CONVERTERS, order: 30, resource: 'pt',
  run({ S, dt, log }) {
    // v4.6.28：维持改耗「粮食」（S.petFood，乐园整包购买）——不再直接扣 PT，
    //   「孵化→PT→维持」的连续 EP 涓流从机制上消失；粮食耗尽才休战。
    // v4.6.42 用户反馈「饿了才吃」：只在进食窗口（果腹度 < 果腹线）扣粮食，
    //   果腹线以上零消耗（petEatingUpkeepPerSec 对高果腹异兽记 0）。
    const petUpkeep = petEatingUpkeepPerSec();
    if (petUpkeep > 0 && (S.petFood || 0) > 0) {
      const used = Math.min(S.petFood, petUpkeep * dt);
      S.petFood = Math.max(0, (S.petFood || 0) - petUpkeep * dt);
    }
    const starvingNow = petStarving();
    if (starvingNow && !S._petStarving && log) log('粮食耗尽：出战异兽已回家休战（加成失效，不再消耗维持）——到异兽面板「乐园」补粮', 'warn');
    else if (!starvingNow && S._petStarving && log) log('粮食充足：异兽重新出战', 'good');
    S._petStarving = starvingNow;
    return petUpkeep > 0 ? { resource: 'food', consumed: petUpkeep * dt } : undefined;
  },
});

// v3.11.2：删除 AI 助手自动补给流。助手不再是「消耗品 + 补给回血」模型，
// 而是常驻班组（自动化工人池，自动分配到开启的动作岗位），无自动补给。

// 供单测 / QA 校验「声明 → 占编」接线完整
export const RESOURCE_FLOW_IDS = Object.freeze([
  'ep:main', 'ep:tentacle', 'ep:lazy', 'rp:atrium',
  'upgrades:produces', 'pt:hatch', 'fuel:burn', 'pt:upkeep',
  'ledger:settle',
]);

// v4.6.25：副作用注册帧尾结算流——导入本模块即生效（main.js 在 tick 前导入）。
registerSettleFlow();
