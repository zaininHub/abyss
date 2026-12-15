// 章节职守（5.3）：由 chapterRhythm.featured 自动生成，每章固定 7 项——
//   引导链 3（顺序解锁，带「前往」深链）+ 日常 2 + 基础 1（本章累计 EP）+ 隐藏 1。
// 硬规则（docs/提案-5.3-资源与玩法重构.md §3.9）：
//   · 奖励只发「本章 featured 玩法主资源」或 EP/RP；不跨玩法、不发 ES/PP。
//   · 每个任务都有 guide.tab + guide.anchor，面板据此渲染「前往」。
//   · 引导链按 requires 顺序完成；未解锁的下一步在 UI 里显示「???」。
// 13~18 章保留 legacy 静态职守（5.3 不落地排期）。
import { CHAPTER_RHYTHM, rhythmOf } from './chapterRhythm.js';
import { BUILDINGS } from './faithBuildings.js';

const chEp = s => Math.max(0, (s.allTimeEp || 0) - (s.chEpStart || 0));
const sumObj = o => Object.values(o || {}).reduce((a, v) => a + (Number(v) || 0), 0);
const countObj = o => Object.keys(o || {}).length;
const baseOf = (s, key) => Number((s._chTaskBase && s._chTaskBase[key]) ?? 0) || 0;
/** 本章增量：当前值 − 换章时快照（旧档无快照时按 0 起算）。 */
const delta = (key, get) => s => Math.max(0, (Number(get(s)) || 0) - baseOf(s, key));

const faithPages = s => sumObj(
  Object.fromEntries(Object.entries((s.religion && s.religion.chron && s.religion.chron.lines) || {})
    .map(([k, line]) => [k, line && line.pages])),
);
const faithRivalWin = s => Object.values((s.religion && s.religion.orgs) || {}).some(o => o && (o.wins || 0) >= 1);
// v5.2.13：`faithEra2`（中土第二纪）随 ch9 hidden 换成圣所增量一并删除——它的唯一消费者已走，
//   留着就是「看起来还在用」的死代码（纪开启本身要走残页+守望，波动不可控，也不适合当职守）。
const faithSyncedAny = s => Object.values((s.religion && s.religion.chron && s.religion.chron.lines) || {}).some(l => l && l.eraState === 'synced');
const ORG_BUILDING_IDS = new Set(BUILDINGS.map(b => b.id));
const faithOrigins = s => Object.entries((s.religion && s.religion.buildings) || {})
  .filter(([id, b]) => ORG_BUILDING_IDS.has(id) && b && b.lv >= 1).length;
const pilgrimCount = s => (s.cultists || []).filter(c => c.org).length;
const colonies = s => Object.keys(s.colonies || {}).filter(k => s.colonies[k]).length;
// v5.2.0：战功职守改「累计入账」口径——读余额时买一次战争科技就把进度打回 0（章内职守凑不满）。
const meritTotal = s => Number((s.mirror && (s.mirror.meritTotal != null ? s.mirror.meritTotal : s.mirror.merit)) || 0);
const sectorsHeld = s => Object.values((s.galactic && s.galactic.sectors) || {}).filter(x => x && x.controlled).length;

// 玩法引导元数据：tab 与主资源。
const GP_META = Object.freeze({
  abyss: { tab: 'relics', primary: 'dm' },
  pets: { tab: 'pets', primary: 'pt' },
  religion: { tab: 'religion', primary: 'faith' },
  star: { tab: 'expedition', primary: 'starCps' },
  mirror: { tab: 'mirror', primary: 'merit' },
  delve: { tab: 'delve', primary: 'vs' },
});

// 每个玩法的分档蓝图（tier 按该玩法在节奏表里第几次成为 featured 取）。
// guide[i] = { name, desc, goal, progress, anchor }；daily 同理；hidden 单条。
const BLUEPRINTS = Object.freeze({
  abyss: [{
    guide: [
      { name: '裂隙初现', desc: '等第一道深渊裂隙在工作台边缘睁开。', goal: 1, progress: s => (s._riftSeen || (s.riftsSealed || 0) > 0 ? 1 : 0), anchor: '[data-rift-buy]' },
      { name: '探采之手', desc: '买一辆载具，让线程下去搬回第一份 DM。', goal: 1, progress: s => ((s.dm || 0) > 0 ? 1 : 0), anchor: '[data-relic-buy]' },
      { name: '首次封印', desc: '把裂隙合拢一次，深渊会记住这件事。', goal: 1, progress: s => (s.riftsSealed || 0), anchor: '[data-rift-buy]' },
    ],
    daily: [
      // v5.2.8（用户 12-12 定「改职守、不动门控」）：原两项日常都吃余烬，而余烬唯一来源是
      //   赛车胜出（racing.stepRacing → riftEmber），赛车门禁 = P房（dm.shop）→ 星图（第 4 章）。
      //   第 1 章看不到 P房 → 余烬恒 0 → 「裂隙升级 2 级」与「遗物入手」永不可达 →
      //   6 项只能完成 3 项 < ceil(6×5/7)=5 → 职守永不清 → 章节永不推进（实测 ch1 372 天
      //   advancedDay=null、prestige=0，ch1~ch5 全线卡死）。
      //   改法（两轮实测校准）：
      //     · 第一轮改「裂隙等级 1 级」+「再次封印 2 次」→ D83 就推进（太快，目标 300~384）：
      //       这两个都是「一次点击」的快项，5 项里 5 项全快 → 节奏由最慢的一个快项决定。
      //     · 现方案：把「裂隙等级」换成「本章累计产出」闸（chEp，与 epTarget 同源），
      //       让 5 项里必然含有 1 项随产量线性累积的慢项 —— 节奏回到产量，而不是点击手速。
      //       goal = epTarget × 0.41（4.1e7 × 0.41 ≈ 1.7e7）；实测 chEp 曲线 D200=6.9M、
      //       D240=10.6M、D260=12.8M（≈0.08M/天）→ 1.7e7 落在 D300~320。
      // v5.2.9（12-12 全链重标定）：自动玩家补齐「EP 窒息急救 / 探采欠供关停 / RP 满仓买研究升级 /
      //   子玩法预留降级」四项真人行为后，各章 chEp 曲线整体上移：同样的 1.7e7 从 D~300 提前到 D290，
      //   整章被 daily1 抢成 D290（快于 360 下界）。上调到 2.5e7 后实测推进 D364。
      { name: '深渊的胃口', desc: '让本章的产出堆到 2500 万。', goal: 2.5e7, progress: s => chEp(s), anchor: '[data-rift-level]' },
      { name: '再次封印', desc: '再合拢一次裂隙，深渊会记住。', goal: 2, progress: s => (s.riftsSealed || 0), anchor: '[data-rift-buy]' },
    ],
    // v5.2.8：原 hidden「攒下 200 余烬」在余烬年产约 1 的前提下要 200 游戏年，是死数据。
    //   但换成「攒 500 DM」又太快（D69 就满——guide 三项奖励本身发 1400 DM，白送）。
    //   本章节奏需要一项「随产量线性累积」的锚：改用 chEp（本章累计产出，与 epTarget 同源），
    //   goal = 本章 epTarget/2 —— 与 PRESTIGE_GATES[ch] 同口径，也就是「本章产量跑到目标的一半」。
    //   v5.2.6 实测：ch1 的 chEp@D372 ≈ 2.04e7 = 4.1e7/2，所以这条正好在 D330~380 达成，
    //   把整章节奏压回用户口径的 360~384 游戏天（其余 4 项快职守不再决定推进日）。
    hidden: { name: '堆积如山的产出', desc: '让本章的产出堆到 2800 万。没有人要求你留这么久。', goal: 2.8e7, progress: s => chEp(s), anchor: '[data-relic-buy]' },
  }],
  pets: [{
    guide: [
      { name: '孵化协议', desc: '用 PT 孵化第一只异兽。', goal: 1, progress: s => countObj(s.pets), anchor: '[data-pet-up]' },
      { name: '喂下第一口', desc: '给异兽投喂一次口粮。', goal: 1, progress: s => ((s._petActs && s._petActs.feed) || 0), anchor: '[data-food-bar]' },
      // v5.2.8（用户 12-12 定）：原 guide3 是「第一次融合」，门禁 fusePets 要求两只 Lv50，
      //   而 petLevelSeconds 每级 ×1.12 复利 → 单只练到 50 级累计 7.7M 现实秒 ≈ 35 游戏年，
      //   ch2 只有 360~384 天 → guideDone 永远不成立 → 第 2 章永不推进（实测 580 天 advancedDay=null）。
      //   改为「孵化第二只异兽」：仍是异兽章的真实内容递进（1 只 → 2 只），且 PT 可达。
      { name: '第二只异兽', desc: '再孵化一只异兽，让乐园热闹起来。', goal: 2, progress: s => countObj(s.pets), anchor: '[data-pet-buy]' },
    ],
    daily: [
      // v5.2.8：同 ch1 —— 5 项/6 项里若全是「一次点击」的快项，推进日由最快凑齐的那天决定
      //   （实测 ch2 只要 PT 够就会在 D100 内清完）。这里放一条随产量线性累积的锚：
      //   goal = epTarget × 0.54（3.5e7 × 0.54 ≈ 1.9e7）；实测 ch2 chEp D200=1.3e7、
      //   D300=1.89e7、D400=2.6e7 → 1.9e7 落在 D300 附近。
      // v5.2.9 重标定（同 ch1）：1.9e7 实测落到 D314 → 上调 2.35e7，实测推进 D377。
      { name: '觉醒的产能', desc: '让本章的产出堆到 2350 万。', goal: 2.35e7, progress: s => chEp(s), anchor: '[data-pet-up]' },
      { name: '照料两次', desc: '本章照料异兽两次。', goal: 2, progress: delta('petCare', s => ((s._petActs && s._petActs.care) || 0)), anchor: '[data-pet-up]' },
    ],
    // v5.2.8：原 hidden「口粮攒到 100」在 PT 断供时是死数据（实测 ch2 全程 petFood=0），
    //   且它本身是快项。改为更高的产量彩蛋（epTarget × 0.63 ≈ 2.2e7），推进后 chEp 归零
    //   → 正常流程不会达成，属于「继续玩下去才会看到的隐藏回响」。
    hidden: { name: '满仓的孵化器', desc: '把本章的产出堆到 2700 万。孵化器一直响着，你没关。', goal: 2.7e7, progress: s => chEp(s), anchor: '[data-pet-silo-food]' },
  }],
  religion: [
    {
      guide: [
        { name: '唤醒信仰', desc: '让工作台听见第一声祈祷。', goal: 1, progress: s => (s.religion && s.religion.unlocked ? 1 : 0), anchor: '[data-religion-unlock]' },
        { name: '立起圣所', desc: '建起第一座圣所。', goal: 1, progress: s => ((s.religion && s.religion.temple) || 0), anchor: '[data-religion-temple]' },
        // v5.2.8：原 guide3 是「第一页残页」（religion.chron.lines[*].pages）。实测 ch3 整章
        //   temples 涨到 3、faith 满仓，但 chron.lines 的残页始终 0 —— 编年史要「派驻线程进组织
        //   → 战线显形 → 寻访残页」三层前置，ch3 的宗教只到「唤醒 + 圣所」，残页不可达。
        //   guideDone 是章节推进的硬条件 → 第 3 章永不推进（实测 560 天 advancedDay=null）。
        // v5.2.9（12-12 ch3 校准）：guide3 从「圣所三级」改为「信仰攒到 1500」。
        //   原因是定价矛盾而非手速：圣所 3 级报价 5e5×1.7² = 1.45e6 EP，而第 3 章的 EP 上限
        //   被结构性扩容压在 1.03M（实测 D101~D451 cap 恒 1.03M），**攒满上限也买不起** →
        //   只能等某次扩容后碰巧入手（实测 D401 才到 3 级）→ 整章拖到 447 天。
        //   按用户 v5.2.8 口径「改职守、不动门控」：换成宗教章最核心的资源累积（信仰），
        //   chapterRhythm 里 ch3 的 primary 就是宗教线，faith 曲线 D201=1034、D301=2236
        //   → 1500 落在 D250 前后，让节奏锚回到 daily2 的产量闸。
        // v5.2.11（12-14 链式实锤）：「当前余额达 1500」是余额口径——圣所止损每次扣 30% 信仰，
        //   实测 D500 曾到 1500、D560 又掉回 998；而职守锁存只在晋升面板渲染那一帧 syncTasks，
        //   done 赌的是「那一帧 faith 恰好够」，不是全程峰值 → guideDone 断链、整章卡死。
        //   没有 faith 终身累计字段，故改用单调的本章累计 EP（与 daily2 同源、更低阈值），
        //   语义仍是「信仰带来的产出」，且止损/扣余额都打不回进度。
        { name: '虔诚的回声', desc: '让本章的产出堆到 2600 万。', goal: 2.6e7, progress: s => chEp(s), anchor: '[data-religion-temple]' },
      ],
      daily: [
        // v5.2.11（12-14 链式实锤）：「圣所 2 级」被子玩家升级守卫 next×2.5≤cps 压住——
        //   ch3 信仰章的 cps 本就吃紧，圣所一路 1 级（全程 p=1/2），同样因 syncTasks 只在晋升帧
        //   锁存而永远差一级。按「改职守、不动门控」换成单调 chEp 的中间阈值，与 guide3/daily2
        //   形成 1.6e7 → 2.3e7 → 3.1e7 阶梯，推进日仍由 daily2 的产量闸决定。
        { name: '香火渐盛', desc: '让本章的产出堆到 3600 万。', goal: 3.6e7, progress: s => chEp(s), anchor: '[data-religion-temple]' },
        // v5.2.8：原 daily2「赞颂一次」要求 FP ≥ 80% 满仓，实测 ch3 的 faith 在 cap 的 1%~57%
        //   之间波动（D350 峰值 3209/4300），且 devotion 全程 0 —— 不可靠。
        //   换成产量闸（epTarget × 0.4 ≈ 6.8e7）：实测 ch3 chEp D300=47.5M、D350=60.8M、
        //   D400=73.4M → 6.8e7 落在 D360~380，把整章节奏锚回 360~384。
        // v5.2.9（12-12 ch3 第三次标定）：门槛从 6.8e7 下调到 5.1e7。
        //   旧口径基于「旧自动玩家」的 chEp 曲线（D300=47.5M、D350=60.8M），换成会花 RP、
        //   会止损转化器的新玩家后 chEp 曲线整体下移（D361=4.92e7、D401=5.75e7，≈2.1e5/天），
        //   6.8e7 要拖到 D446。5.1e7 → 落在 D≈370（目标 360~384）。
        { name: '信仰的产能', desc: '让本章的产出堆到 5100 万。', goal: 5.1e7, progress: s => chEp(s), anchor: '[data-religion-temple]' },
      ],
      hidden: { name: '初胜', desc: '在组织的第一次对决里压过对手。', goal: 1, progress: s => (faithRivalWin(s) ? 1 : 0), anchor: '[data-split-org]' },
    },
    {
      // v5.2.10（12-13 ch6 实测重排，按用户 v5.2.8 口径「改职守、不动门控/上限」）：
      //   原三项「第一位朝圣者 / 残页成纪 / 封存的回响」当章**结构性不可达**：
      //   · 残页要 residueGateRate ≥ 0.25 FP/s 才显形（data/faithCampaigns gateRate），
      //     而 ch6 圣所 Lv5（0.05/s）+ 香火 Lv5 只有 ~0.16/s；实测 D500 仍 gate=false、pages=0。
      //   · 朝圣者每名吃 0.1 FP/s，产率不够时一招募就永久断供（duty.state='dead'），
      //     宗室把 FP 全吃掉 → faith 恒 0（实测 D400 faith=0、只清 3/6 项）。
      //   · 封存要一整纪（需残页齐），随残页一并不可达。
      //   新结构 = 4 快 + 2 慢（慢项仍由产量决定推进日）：圣所三级 → 赞颂（FP 攒到八成）
      //   → 超验一层 → 圣所四级，另配两条本章累计产出闸。
      // v5.2.11（12-13 修复圣所开关后续跑，ch6 实测 332 天偏快）：两条产量闸原为 2.1e8 / 2.3e8，
      //   chEp 在 D300 就到 228M —— 闸在 D≈300 就被清掉，推进日实际由**赞颂/超验的信仰周期**
      //   决定（D332 一次赞颂+超验齐活就推进）。实测 chEp 斜率 D300=228.4M、D330=265.1M
      //   ≈ 1.22M/天 → 3.1e8 落在 D≈367（目标 360~384 的中段），让产量重新成为节奏锚。
      guide: [
        { name: '圣所三级', desc: '把圣所升到 3 级，让祈祷有回声。', goal: 3, progress: s => ((s.religion && s.religion.temple) || 0), anchor: '[data-religion-temple]' },
        { name: '第一次赞颂', desc: '把信仰攒到八成，向上升一次。', goal: 1, progress: delta('devotion', s => s.devotion || 0), anchor: '[data-religion-praise]' },
        { name: '超验一层', desc: '用积攒的虔诚完成一次超验。', goal: 1, progress: delta('transcend', s => s.transcend || 0), anchor: '[data-religion-transcend]' },
      ],
      daily: [
        { name: '圣所四级', desc: '把圣所升到 4 级。', goal: 4, progress: s => ((s.religion && s.religion.temple) || 0), anchor: '[data-religion-temple]' },
        // v5.2.14（第 7 轮链式）：2.5e8 实测 D346 清掉（快 20 天）。尾段已过陡升段，
        //   D340=2.403e8、D345=2.494e8（≈1.8M/天且递减）→ D375 ≈ 2.9e8，取 2.85e8；
        //   hidden 3.35e8 仍居其上作备胎。
        { name: '神格的产能', desc: '让本章的产出堆到 2 亿 8500 万。', goal: 2.85e8, progress: s => chEp(s), anchor: '[data-religion-temple]' },
      ],
      hidden: { name: '静默的积累', desc: '让本章的产出堆到 3 亿 3500 万。没有人要求你留下这么久。', goal: 3.35e8, progress: s => chEp(s), anchor: '[data-religion-temple]' },
    },
    {
      guide: [
        // v5.2.12（12-14 全链路链式实锤）：圣所等级与超验层数是**跨章绝对量**——
        //   ch8（星战线）跑了 300 多天，副线宗教早已把圣所顶到 8/12 级、超验 ≥3 层，
        //   于是 ch9 一进章就有 4 项达标（guide1/guide2/daily2/hidden），
        //   D358（进章第 25 天）就推完——5/7 门槛被白送，节奏与投入完全脱钩。
        //   按既定口径「改职守、不动门控」：三项改成**章内增量**（本章再升几级 / 再超验一次）。
        // v5.2.13（12-14 第 6 轮链式 · 上一版仍然判死引导链）：改成章内增量后，ch9 实测
        //   **D405 才买到第一级圣所**（子玩家升级守卫 next×2.5≤cps + EP 水位 gate 同时满足
        //   要等到 cps 上一个档），随后 D406~D410 一次性连升 5 级 → 引导链把整章钉在 410 天。
        //   guideDone 是硬条件，圣所又天然晚到，故引导链彻底不碰圣所：换成宗教章真实的
        //   「赞颂 / 超验 / 本章产出」三环（实测 devotion 在 D100 已累计 2016 次、
        //   超验 D90 完成），圣所增量降级为 hidden（永不参与推进，只作长线目标）。
        { name: '祭坛的回声', desc: '本章至少赞颂一次。', goal: 1, progress: delta('devotion', s => s.devotion || 0), anchor: '[data-religion-praise]' },
        { name: '越过界限', desc: '本章再完成一次超验。', goal: 1, progress: delta('transcend', s => s.transcend || 0), anchor: '[data-religion-transcend]' },
        // 引导链第三环：本章产出中间档（实测 chEp D300=162G、D340=4.45T）→ 5e11 落在 D310 前后，
        //   早于节奏锚，只负责「本章确实在跑」而不夺锚。
        { name: '深渊的呼吸', desc: '让本章的产出堆到 5000 亿。', goal: 5e11, progress: s => chEp(s), anchor: '[data-religion-temple]' },
      ],
      // v5.2.11（12-13 ch9 预校准）：圣所十级（累计 3e5×1.55^lv ≈ 3.8e7 EP）在本章 EP 量级下
      //   是**快项**，6 项里只剩「超验三层」一个慢项 → 推进日由信仰周期/手速决定（同 ch4/ch5 的病）。
      //   把 daily1 换成 chEp 产量闸（节奏锚），超验三层保留为宗教侧的慢项；
      //   hidden 的「镜渊开启」换成第二慢项（纪开启要走残页+守望，波动太大，不适合当锚）。
      daily: [
        // v5.2.12（12-14 全链路链式实测）：ch9 曾 562 天推进（超 178 天）——1.7e10 是按
        //   单章高产能种子标定的，链式输入（prestige=26 / es=1800）下 chEp 曲线为
        //   D372=5.57G、D450=9.32G、D500=12.3G、D560=16.9G → 1.7e10 正好落在 D562。
        //   按 D372 真值下调到 5.6e9（预计 D372~375）；hidden「镜渊开启」D343 完成，
        //   仍早于闸值，不夺锚。超验三层保留为宗教侧慢项。
        // v5.2.13（第 6 轮链式，引导链已脱圣所）：实测 chEp D340=4.45T、D360=11.8T、
        //   D372=18.2T（≈0.6T/天且在加速）→ 节奏锚取 1.85e13（预计 D373）。
        //   两项日常 + 三项引导 = 5 项（5/7 门槛），推进日由本闸决定；hidden 圣所增量为备胎。
        // v5.2.15（第 8 轮链式）：3.3e13 实测 D353 清掉（快 7 天）。真值 D340=2.01e13、D349=2.89e13、
        //   D352=3.28e13（≈1.3e12/天且在加速，日环比 ×1.035）→ D370 ≈ 3.28e13×1.035^18 ≈ 6.1e13。
        //   取 5.5e13（≈D368，落在 360~384 带内）；第二慢项 4e12 仍在其前，不夺锚。
        { name: '深渊的产能', desc: '让本章的产出堆到 5 万 5000 亿。', goal: 5.5e13, progress: s => chEp(s), anchor: '[data-religion-temple]' },
        // v5.2.12：超验层数同样是跨章绝对量（进章即有 3 层）→ 改成章内增量。
        { name: '深潜的供物', desc: '让本章的产出堆到 4 万亿。', goal: 4e12, progress: s => chEp(s), anchor: '[data-religion-temple]' },
      ],
      // v5.2.13：第二慢项从「镜渊开启」（纪开启要走残页+守望，波动不可控）换成章内圣所增量——
      //   实测它稳定在 D405 之后才动，永远落在节奏锚之后，等于一个真实的「长线目标」。
      hidden: { name: '圣所再高', desc: '本章累计把圣所升 5 级。没有人要求你走到这里。', goal: 5, progress: delta('temple', s => (s.religion && s.religion.temple) || 0), anchor: '[data-religion-temple]' },
    },
  ],
  star: [
    {
      guide: [
        { name: '深空探测', desc: '研究「深空探测」，把天线竖起来。', goal: 1, progress: s => (s.tech && s.tech.deep_space ? 1 : 0), anchor: '[data-star-task]' },
        { name: '第一次远征', desc: '派出一支探测队。', goal: 1, progress: s => (s.expeditionsDone || 0), anchor: '[data-galaxy]' },
        { name: '月球返航', desc: '完成一次星系探索。', goal: 1, progress: s => sumObj(s.galaxyDone), anchor: '[data-galaxy]' },
      ],
      daily: [
        { name: '本章远征三次', desc: '本章派出三支探测队。', goal: 3, progress: delta('expeditionsDone', s => s.expeditionsDone || 0), anchor: '[data-galaxy]' },
        // v5.2.9（12-12 ch4 校准）：原 daily2 是「跃迁一次」——又一项「点一下就完成」的快项。
        //   6 项职守里 5 项全是点击/一次成型的快项时，推进日由最快凑齐的那天决定：
        //   实测 D233 就推进（用户口径 360~384），比目标快了 ~40%。
        //   按 ch1/ch2/ch3 已验证的规律，每章必须含 **1 项随产量线性累积** 的慢项，
        //   本项改成「本章累计产出」闸（chEp，与 epTarget 同源），节奏回到产量而不是手速。
        //   goal = epTarget(1.3e8) × 0.81 ≈ 1.05 亿：实测 ch4 chEp 曲线 D300=72.0M、D320=80.6M、
        //   D330=85.2M、D350=97.2M（≈0.48M/天，cps 1307）→ 1.05 亿 落在 D360~366。
        // v5.2.9 重标定（12-12）：新玩家让 ch4 的 chEp 曲线整体提前 ~15%（1.05e8 从 D365 提前到 D304）
        //   → 上调到 1.17e8，实测推进 D386/D~380 区间；hidden 1.38e8 只作第二慢项。
        // v5.2.12（12-14 全链路链式实测）：链式种子下 ch4 实测推进 390 天（超 384 上界 6 天）。
        //   该章曲线（链式输入 prestige=10/es=320）：D350=95.1M、D372=105.0M、D384=113.0M、
        //   D390=117M（≈0.6M/天）→ 旧闸 1.17e8 正好卡在 D390。按 D372 真值下调到 1.05e8，
        //   预计 D372~375，留 ±10 天链式漂移余量。hidden 1.38e8 保持（第二慢项，不参与推进日）。
        { name: '星域的胃口', desc: '让本章的产出堆到 1 亿 500 万。', goal: 1.05e8, progress: s => chEp(s), anchor: '[data-galaxy]' },
      ],
      // v5.2.9（12-12 ch4 第二次校准）：hidden（原「星尘初页」= starRes>0，D220 就完成）也改成
      //   产量闸。原因是「5/7」算术：6 项要清 5 项，若只剩 1 项慢项、其余 5 项全是快项，
      //   那 5 项快项本身就够 5 项 → 慢项形同虚设（实测 D233 推进，chEp 闸 4400 万 / 目标 8400 万，
      //   gateDone 已满）。ch1~ch3 的已验证配比是 **4 快 + 2 慢**（慢项 2 项里较小的那个决定推进日）。
      //   这里把第二项慢项设得比 daily2 高，于是真正的节奏锚 = daily2 的 8400 万。
      hidden: { name: '深空的回响', desc: '让本章的产出堆到 1 亿 3800 万。没有人要求你走到这里。', goal: 1.38e8, progress: s => chEp(s), anchor: '[data-star-up]' },
    },
    {
      guide: [
        // v5.2.12（12-14 链式实锤 · ch5 437 天不可再压缩）：原 guide1「本章远征三次」+
        //   guide3「第二颗星（完成两个星系）」把本章锁在**火星票**上——火星 ep:1e7，
        //   而 ch5 的 EP 上限即便被「门票扩容」守则推到 2.06e7，攒够 1e7 也要到 D435
        //   （实测余额峰值 9.71e6，D437 才买票→航行 2 天→推进），超 384 上界 53 天。
        //   按既定口径「改职守、不动门控/定价」：把引导链改成**月球循环**（月球票 3e5，
        //   逐站链允许重复派已完成的站），三次远征 → 首次征召（月球每趟给 8 星核）→ 再三远征。
        //   火星留给玩家自愿推进（daily 的远征五次仍算、星图覆盖照旧），但**不再卡章**。
        { name: '本章远征一次', desc: '派出一支探测队，试试星图的深浅。', goal: 1, progress: delta('expeditionsDone', s => s.expeditionsDone || 0), anchor: '[data-galaxy]' },
        // v5.2.9（12-12 ch5 死锁根因修复）：星核真源是嵌套字段 S.starchart.starCore
        //   （modules/starState.js:88 starCoreCount → starState().starCore），而旧写法读顶层
        //   s.starCore 恒 undefined → 本项永远 0 分 → 引导链第二环永不解锁 → 第三环
        //   「第二颗星」连带永远锁死 → 6 项职守只能清 4 项 < 5/7 门槛 → 整章 560 天推进不了
        //   （实测 ch5 advancedDay=null、tasks 4/6、D560 时 daily2/hidden 都已完成）。
        //   语义按 desc 对齐「征召过一次」：抽卡次数 > 0 即完成；同时保留「手里有星核」作为
        //   等价证据（旧档玩家可能已抽过但 gacha.total 未记）。
        { name: '首次征召', desc: '用星核征召一次。', goal: 1, progress: s => {
          const st = (s && s.starchart) || {};
          const pulled = ((st.gacha && st.gacha.total) || 0) > 0;
          return pulled || (st.starCore || 0) > 0 ? 1 : 0;
        }, anchor: '[data-gacha-pull]' },
        // v5.2.12：原「第二颗星（两个星系）」需要火星（票 1e7）→ 攒票就要 200+ 天。
        //   换成「本章远征三次」（与 guide1 形成 1 → 3 的递进），月球循环即可完成。
        { name: '远征成习', desc: '本章累计派出三支探测队。', goal: 3, progress: delta('expeditionsDone', s => s.expeditionsDone || 0), anchor: '[data-galaxy]' },
      ],
      daily: [
        { name: '本章远征五次', desc: '本章派出五支探测队。', goal: 5, progress: delta('expeditionsDone', s => s.expeditionsDone || 0), anchor: '[data-galaxy]' },
        // v5.2.9（12-12 ch5）：同 ch4 的「4 快 + 2 慢」配比——原 daily2「跃迁三次」是快项，
        //   6 项里 6 项全快 → 推进日由手速决定。改为「本章累计产出」闸。
        //   标定实测（ch5 首轮完整曲线，cps 169→5738）：D241=8.32e7、D271=1.05e8、
        //   D301=1.33e8、D331=1.60e8、D361=2.16e8、D391=2.85e8（≈0.85e6/天）。
        //   5/7 门槛下「第 5 项」= min(daily2, hidden)，所以 daily2 就是节奏锚：
        //   取 2.2 亿 → 落在 D≈362（目标 360~384）。
        // v5.2.9 重标定（12-12）：2.1e8 在两次全链跑里分别给出 D363 / D384（链式敏感 ±20 天，
        //   ch5 的输入种子来自 ch4 终态）→ 下调到 1.95e8 稳住中段，实测 D376。
        // v5.2.12（12-14 全链路）：链式实测 ch5 推进 443 天（超 59 天），但**不是本闸的锅**——
        //   该章 420 天里远征一次都没完成（expTotal 恒 16，D437 才 +3），真正卡点是星图门票：
        //   火星票 ep:1e7 而 ch5 的 EP 余额峰值仅 3.9M（产出被立即买升级花掉）→ 子玩家攒不到票。
        //   已补「星图门票攒钱」守则（测试侧）；本闸同步按链式曲线 D372=162.2M 调到 1.62e8，
        //   使门票一旦买通、远征恢复后节奏回到产量锚（原 1.95e8 对应 D411，偏晚 40 天）。
        // v5.2.12：链式实测（门票守则生效后）曲线变了——D300=127M、D330=163M、D372=255M、
        //   D400=327M。要落 D372 需 2.55e8（原 1.62e8 在 D330 就清了，偏早 42 天）。
        // v5.2.13（12-14 全链路第 6 轮 · 星钟快照修复后重标定）：星线恢复后 ch5 的 chEp 曲线
        //   （链式输入 prestige=17 / es=900）为 D300=96.9M、D320=108.4M、D340=124.8M
        //   （≈0.82M/天）→ 原 1.3e8 在 D350 清掉（快 10 天）。按 D372 外推取 1.5e8。
        { name: '星域的胃口', desc: '让本章的产出堆到 1 亿 5000 万。', goal: 1.5e8, progress: s => chEp(s), anchor: '[data-galaxy]' },
      ],
      // v5.2.9：原 hidden「攒 3 枚星核」也是快项（远征回来就有），一并换成产量闸。
      //   3.0 亿 ≈ D395，作为第二慢项——永远不是推进的必要条件（它只会让「5/7」里
      //   可选的那一项更晚到，从而不影响 daily2 定下的节奏）。
      hidden: { name: '深空的回响', desc: '让本章的产出堆到 3 亿。没有人要求你走到这里。', goal: 3.0e8, progress: s => chEp(s), anchor: '[data-gacha-pull]' },
    },
    {
      // v5.2.11（12-13 ch8 校准 · 同 ch7 的「职守撞门控」）：旧 guide 第三环是「死星攻坚」，
      //   而 `assaultDeathStar()` 的硬门槛 `WAR.assaultChapter = 9` —— ch8 永远点不动。
      //   引导链是**全清才算 guideDone** 的硬条件（modules/tasks.guideDone），所以这一条
      //   直接把整章判死。按既定口径「改职守、不动门控」：ch8 换成「星区二控」（同一个
      //   sectorsHeld，只是目标 2），死星攻坚留给真正开放的 ch12（star[3] 里已有位置）。
      //   另按 4 快 + 2 慢 配比，把 hidden 的「帝国残响」换成 chEp 闸。
      guide: [
        { name: '星区控制', desc: '让战争线控制一个星区。', goal: 1, progress: s => sectorsHeld(s), anchor: '[data-sector-attack]' },
        // v5.2.11（12-13 ch8 二次校准）：原「击退反攻」在**数值上打不过**——
        //   来袭战力 = 30 + 章节×20 + 晋升×5（ch8 + prestige 41 = 395），
        //   而舰队容量 = 6 + 星线加成 + 本星区（ch8 实测 7 格）、侦察艇战力 10；
        //   能撑到 395 只有靠「星线·fleet」（容量/战力加成），而星线要抽卡出线程 →
        //   自动玩家（乃至多数玩家）在本章拿不到。实测 D621：fleet scout×10 战力 100、
        //   credits 123（10 艘侦察艇的 cpS 把信用点吸干）、raidsRepelled 恒 0、整章判死。
        //   按既定口径：**击退反攻降级为 hidden（不参与 guideDone，也不再卡推进）**，
        //   guide 换成「船坞成军」——真人第二章就会做的事（造满几艘能打的船）。
        { name: '船坞成军', desc: '让舰队里至少有四艘舰船。', goal: 4, progress: s => {
          const f = (s.galactic && s.galactic.fleet) || {};
          return Object.values(f).reduce((a, v) => a + (Number(v) || 0), 0);
        }, anchor: '[data-ship-build]' },
        { name: '星区二控', desc: '再拿下一个星区。', goal: 2, progress: s => sectorsHeld(s), anchor: '[data-sector-attack]' },
      ],
      daily: [
        // v5.2.11 实测：ch8 的「本章远征五次」全程不动（远征需要燃料/星尘铺路，星线未通时冻结），
        //   成了 5/6 门槛上的死项。换成同一条战线里**确实在推进**的「星区三控」（实测已控 5 个）。
        // v5.2.12（12-14 全链路链式实测）：**「5/7 算术」陷阱复发**——旧 ch8 的 6 项里
        //   guide1/guide3/daily1 全是 sectorsHeld（1/2/3 同维度递增），加上 guide2 船坞成军，
        //   4 项快项在 D300 前全清；第 5 项只要 hidden「击退反攻」一达成即放行 →
        //   D303 就推进（实测 chEp 才 25M / 闸 15.5G），慢项完全没参与，推进日由动作时机决定。
        //   按既定配比改成 **4 快 + 2 慢**：daily1 从「星区三控」（与 guide 重复的第三档）换成
        //   chEp 产量闸当节奏锚；daily2 1.55e10 保留为第二慢项（备胎，不夺锚）。
        //   闸值取 4.5e9：ch9（紧接本章）链式 D372=5.57G，ch8 产能略低于 ch9 → 预计 D≈370~380。
        { name: '星域的产能', desc: '让本章的产出堆到 45 亿。', goal: 4.5e9, progress: s => chEp(s), anchor: '[data-sector-attack]' },
        // v5.2.11 实测：chEp 在 ch8 是**跨晋升累计**（晋升会清零 runEarned），D406=17.5G、D621=60.5G。
        //   15.5G ≈ D372（目标中段），晋升锯齿轮带来的 ±10% 由 360~384 窗口吸收。
        // v5.2.13（第 6 轮链式）：ch8 实测 chEp D360=12.6G、D372=13.8G、D384=15.7G（≈1.6G/天）
        //   → 原 1.84e10 在 D405 清掉（慢 21 天）。按 D372 真值下调到 1.40e10（预计 D373）。
        // v5.2.14（第 7 轮链式，星钟修好后的真曲线）：D330=5.46G、D350=6.86G、D370=7.90G
        //   → 1.40e10 直到 D452 才清（慢 68 天）。1.6G/天 是**被幻觉航程堵住时**的斜率，作废。
        // v5.2.15（第 8→9 轮：ch7 从 416 收紧到 373 后，ch8 的输入变弱，整条曲线下移）：
        //   实测 D240=3.33G、D280=6.59G、D291=8.15G（≈1.4e8/天）→ 8.3e9 在 D292 就清（快 80 天）。
        //   按同斜率外推 D372 ≈ 8.15G + 80×1.4e8 ≈ 1.94e10 → 取 1.95e10（daily1 4.5e9 仍在 D254，是第一档）。
        { name: '星域的胃口', desc: '让本章的产出堆到 195 亿。', goal: 1.95e10, progress: s => chEp(s), anchor: '[data-galaxy]' },
      ],
      hidden: { name: '击退反攻', desc: '击退一次帝国反攻。星图边缘会安静很久。', goal: 1, progress: s => ((s.galactic && s.galactic.raidsRepelled) || 0), anchor: '[data-sector-attack]' },
    },
    {
      guide: [
        { name: '第一个殖民地', desc: '在星系里写下自己的第一台服务器。', goal: 1, progress: s => colonies(s), anchor: '[data-galaxy]' },
        { name: '星系全图', desc: '完成六个星系的探索。', goal: 6, progress: s => sumObj(s.galaxyDone), anchor: '[data-galaxy]' },
        { name: '第二个殖民地', desc: '再建一个殖民地。', goal: 2, progress: s => colonies(s), anchor: '[data-galaxy]' },
      ],
      // v5.2.11（12-13 ch12 预校准）：原 6 项全是快项（远征/跃迁/殖民地）→ 推进日=手速。
      //   daily2 换成 chEp 产量闸当节奏锚；hidden 的「六殖民地」保留为第二慢项。
      daily: [
        { name: '本章远征十次', desc: '本章派出十支探测队。', goal: 10, progress: delta('expeditionsDone', s => s.expeditionsDone || 0), anchor: '[data-galaxy]' },
        // 闸值待标定（v5.2.11：ch10 实测到 4.5e12 才落 D≈372，ch12 产能更高）——
        //   先给 1.0e12 跑一轮拿曲线，再按尾段斜率回调。
        // 闸值标定（v5.2.11 ch12 实测）：1.0e12 在 D≈120 就被清掉（推进日由殖民地/产出决定）。
        //   实测 chEp D200=3.7T、D230=6.8T、D238=7.9T（≈0.14T/天，cps 182M→259M）
        //   → 目标 D≈372 取 3.3e13。
        //   二跑 3.3e13 → D326（还差 45 天）。实测 D300=2.53e13、D320=3.14e13（≈0.03e13/天，
        //   cps 614M）→ 4.8e13 ≈ D372。
        //   三跑 4.8e13 → D358。尾段 chEp：D345=4.28e13、D355=4.71e13（≈0.043e13/天）
        //   → 5.2e13 ≈ D367（落在 360~384 中段，留链式 ±20 天余量）。
        // v5.2.13（第 6 轮链式）：ch12 实测 chEp D360=24.7T、D372=27.2T、D384=29.9T（≈2.7T/天）
        //   → 原 5.2e13 在 D458 清掉（慢 74 天）。按 D372 真值下调到 2.75e13。
        // v5.2.15（第 9 轮 · ch11 定稿 373 后的真实长跑曲线）：ch12 实测 D300=1.19e14、
        //   D340=2.48e14、**D360=2.97e14、D372=3.29e14**、D384=3.75e14 → 取 3.28e14 落 D372。
        //   （探测用的 1.2e15 跑到 D500，整章慢 128 天。）
        { name: '造物的胃口', desc: '让本章的产出堆到 328 万亿。', goal: 3.28e14, progress: s => chEp(s), anchor: '[data-galaxy]' },
      ],
      hidden: { name: '六殖民地', desc: '把六个星系都变成你的服务器。', goal: 6, progress: s => colonies(s), anchor: '[data-galaxy]' },
    },
  ],
  mirror: [
    {
      // v5.2.11（12-13 ch7 校准 · **职守结构性不可达的根因**）：
      //   旧 guide 要求「战争科技一级」、daily 要求「战争科技两级」、hidden「窥见输出」，
      //   但 `warUnlocked()` = `SUB_CHAPTERS.mirrorwar = 8` —— ch7 整章根本没有算力战争面板，
      //   `syncMirrorMerit()` 也早退（战功不产）。实测 --from 7 跑到 D712：
      //   contract=conqueror、战功 120、**mirror.techs = {}** → 引导链第二环永不解锁 →
      //   6 项只能清 1 项 < 5/7 → 整章必死（这也解释了老报告 ch7 advancedDay=null）。
      //   按既定口径「职守目标不可达 → 改职守，不动门控」（第 8 章解锁算力战争是产品口径），
      //   ch7 的职守改成「契约 + 产出」：签约 → 条款达成（产出翻倍，契约本身的条件）→ 本章产出。
      //   打仗、议会那两块交给真正解锁它们的 ch8 / ch10。
      guide: [
        { name: '签下契约', desc: '接受另一条时间线的第一次通讯。', goal: 1, progress: s => (s.mirrorRun && s.mirrorRun.contract ? 1 : 0), anchor: '[data-mirror-contract]' },
        // 条款达成 = 征服者契约的「产出翻倍」（镜像页第一份契约就是它，自动玩家点的也是它）。
        //   不引入 data 层对 modules/mirror 的依赖（避免 data→modules 反向 import），条件内联。
        { name: '条款达成', desc: '让本局产出比签约时翻一倍。', goal: 1, progress: s => {
          const m = s.mirrorRun || {};
          if (!m.contract) return 0;
          const base = Math.max(1, m.base || 1);
          return (s.runEarned || 0) >= base * 2 ? 1 : 0;
        }, anchor: '[data-mirror-contract]' },
        // v5.2.12（12-14 全链路链式实测）：ch7 曾 294 天推进（超快 66 天）——三个 chEp 闸
        //   全部偏早：guide3 1.7e9 在 D288 清、daily2 1.85e9 在 D290 清。链式曲线（prestige=22 /
        //   es=1300 输入）为 D200=690M、D250=1231M、D293=1993M（≈17.7M/天，超线性）。
        //   按 D372 外推 ≈3.39e9 → guide3 设 3.0e9（引导链最晚 D≈355，留解锁余量）、
        //   daily2 设 3.3e9（节奏锚，预计 D≈368~374）。两档形成阶梯，hidden 3.6e9 作备胎。
        // v5.2.13（12-14 第 6 轮链式 · 星钟修复后曲线整体下移）：远征真的跑起来后，EP 有一部分
        //   变成了门票（galaxyCost 含 ×5 的 EP），ch7 的 chEp 曲线比「星线被幻觉航程堵死」时低一档：
        //   实测 D340=1.217G、D372=1.51G（≈9M/天）。原 3.4e9 直到 D503 才清 → 整章 516 天。
        // v5.2.14（第 8 轮链式实测复核）：1.40e9 到 D402 才清、1.52e9 到 D416 → 整章 416 天（慢 44）。
        //   实测真值：D360=1.036G、**D372=1.123G**、D400=1.392G（≈9.6M/天）。按 D372 取 1.10e9。
        { name: '契约的胃口', desc: '让本章的产出堆到 11 亿。', goal: 1.1e9, progress: s => chEp(s), anchor: '[data-mirror-contract]' },
      ],
      daily: [
        { name: '本章远征三次', desc: '本章派出三支探测队。', goal: 3, progress: delta('expeditionsDone', s => s.expeditionsDone || 0), anchor: '[data-galaxy]' },
        // 节奏锚（v5.2.11 二轮实测回调）：chEp 在 ch7 是**超线性**的，而且对自动玩家的
        //   RP 出口极敏感——修完「RP 满仓仍开蒸馏」之后整条曲线后移（2.45e9 从 D364 拖到 D399）。
        //   实测 chEp：D350=1.60G、D360=1.71G、D365=1.77G、**D372=1.84G**、D380=1.93G、D390=2.28G。
        //   取 1.85e9 → 落 D≈372（目标中段）。第二慢项 hidden 2.0e9 只作备胎、不参与推进日。
        // v5.2.14（第 8 轮链式）：按真值 D372=1.123G 下调节奏锚到 1.13e9（≈D373）；hidden 1.25e9 备胎。
        { name: '镜像的胃口', desc: '让本章的产出堆到 11 亿 3000 万。', goal: 1.13e9, progress: s => chEp(s), anchor: '[data-mirror-war]' },
      ],
      hidden: { name: '另一条时间线也在数钱', desc: '让本章的产出堆到 12 亿 5000 万。没有人要求你走到这里。', goal: 1.25e9, progress: s => chEp(s), anchor: '[data-mirror-contract]' },
    },
    {
      guide: [
        { name: '坐上一席', desc: '在三方议会里选一个席位。', goal: 1, progress: s => (s.mirrorRun && s.mirrorRun.council ? 1 : 0), anchor: '[data-mirror-council]' },
        { name: '战争科技三级', desc: '把战争科技点到 3 级。', goal: 3, progress: s => sumObj(s.mirror && s.mirror.techs), anchor: '[data-mirror-war]' },
        { name: '所有席位', desc: '把三席都坐过一遍。', goal: 1, progress: s => (s.mirror && s.mirror.allSeen ? 1 : 0), anchor: '[data-mirror-council]' },
      ],
      // v5.2.11（12-13 ch10 预校准）：原 6 项全是快项（选席 / 科技等级 / 战功余额 / 图鉴）
      //   → 推进日由手速与点击额度决定（ch4/ch5/ch7 已被这条规律坑过三次）。
      //   按已验证的 4 快 + 2 慢 配比：daily2 与 hidden 换成 chEp 产量闸，
      //   让节奏重新由产量决定。战功累积/科技等级保留为镜像侧的成长项。
      //   闸值由 ch10 首跑实测标定：3.0e10 在 **D251** 就被清掉（fast）——
      //   实测 chEp：D200=10.46G、D230=18.04G、D245=26.49G、**D250=29.44G**，
      //   尾段斜率 ≈0.59G/天（cps 403K→1.23M，本章产能爬得比 ch9 快一档）。
      //   二跑 1.0e11 → 仍太快（**D292**）：D288 出现一次产能跃变（cps 2.2M→16.5M、
      //   RP 1.3K→13.1M，只在 scribble+1 / parallel+1 之后发生），之后 chEp 是**指数段**
      //   （D290→291 一天涨 11G）。指数段里闸值必须跨一个数量级才落得到 D≈372，
      //   三跑 1.0e12 → **D339**（还是差 20 天以上）；实测该段 chEp：D320=0.445T、
      //   D330=0.635T、D335=0.735T，尾段 ≈0.05~0.13T/天且在加速 → 要落 D≈372 需 2.4e12。
      //   这也是 ch10 之后章节的共同特征：晚期产能复合增长 → 天数只能靠「跨数量级的
      //   四跑 2.4e12 → **D354**（还差 6 天）。实测尾段 chEp：D340=1.183T、D345=1.537T、
      //   D350=2.037T、D353=2.328T（≈0.09~0.10T/天、每天加速约 2%）→ 按这个曲率
      //   推到 D≈372 需 4.5e12。
      daily: [
        { name: '战功累积', desc: '累计入账 30 点战功。', goal: 30, progress: meritTotal, anchor: '[data-mirror-war]' },
        // v5.2.12（12-14 全链路链式实测，**重大标定错误**）：ch10 跑满 750 天预算仍未推进。
        //   旧闸 4.5e12 是在「单章高产能种子」下标定的（那次 D372 达标），但**链式输入**
        //   （prestige=26 / es=1800，无 ch9 的指数跃变）产能低一个数量级：实测
        //   D200=5.4G、D300=14.5G、D372=22.5G、D500=61.2G、D750=456G(4.56e11)——
        //   4.5e12 要到 D≈1150，远超预算。验收口径是链式，故按链式 D372 真值定 2.3e10
        //   （预计 D≈375）。hidden 2.5e10 保持高于 daily2，只作备胎不夺锚。
        //   教训：晚期章闸值必须用**链式**曲线标定，单章种子的指数跃变会给出 10~200 倍的假值。
        // v5.2.13（12-14 第 6 轮链式 · 推翻上一版「链式真值」结论）：上一版把 4.5e12 砍到 2.3e10，
        //   依据的「链式低一个数量级」曲线其实是**星钟快照缺键**造成的（在途远征 startDay=391.9
        //   而新章 starDay 从 0 起算 → 一个槽位被幻觉航程占死 392 天，星线半停摆）。
        //   修好 starchart 快照后 ch10 的 chEp 回到与 ch9/ch11 同量级（ch9 D372=18.2T、
        //   ch11 D372=16.9T），2.3e10 进章 40 天内就清掉（第 6 轮链 ch9 的 45 天宽限窗里
        //   直接把 ch10 也推了过去 → 链式章号错位 FAIL）。按邻居章同量级取 1.6e13（待本轮实测微调）。
        // v5.2.14（第 7 轮链式实测）：ch10 的 chEp 曲线并不比邻居低——D160=1.67T、D180=3.56T、
        //   D200=10.5T（≈3.5e11/天且在加速）。1.6e13 在 D216 清掉（快 160 天）。
        //   按同斜率外推 D375 ≈ 10.5T + 175×3.5e11 ≈ 7.2e13；后期 cps 抬升会更快，取 6.5e13
        //   （宁可略晚、由 360~384 带宽吸收）。hidden 同步抬到 7.0e13，只作备胎。
        // v5.2.15（第 9 轮 ch8=376 / ch9=381 定稿后的真实长跑曲线，ch10 跑到 750 天采样）：
        //   **指数外推再次翻车**——按 cps 日环比外推的 8e14 到 750 天才 2.16e14，整章判 FAIL。
        //   实测锚点：D300=8.78T、D340=14.2T、**D360=16.2T、D372=17.9T**、D384=20.1T、D400=24.5T
        //   （≈1.4e11/天，早已脱离指数段、转为近线性）。取 1.79e13 直接落 D372。
        //   结构隐患记在此：guide1/2/3 + daily1 全是跨章绝对量（进章即绿），推进日 100% 由本闸决定，
        //   所以这里只能用**实测点**、不能外推。
        { name: '镜像的席位', desc: '让本章的产出堆到 17 万 9000 亿。', goal: 1.79e13, progress: s => chEp(s), anchor: '[data-mirror-council]' },
      ],
      hidden: { name: '另一条时间线的账本', desc: '让本章的产出堆到 26 万亿。没有人要求你走到这里。', goal: 2.6e13, progress: s => chEp(s), anchor: '[data-mirror-council]' },
    },
  ],
  delve: [{
    guide: [
      { name: '唤醒深渊之眼', desc: '在深潜面板里完成第一次下潜。', goal: 1, progress: s => (s.delve && s.delve.unlocked ? 1 : 0), anchor: '[data-delve-unlock]' },
      { name: '首次注入', desc: '把 VS 注入深潜。', goal: 1, progress: s => (((s.delve && s.delve.depth) || 0) >= 1 || ((s.delve && s.delve.xp) || 0) > 0 ? 1 : 0), anchor: '[data-delve-inject]' },
      { name: '深潜升级', desc: '买下第一项深潜升级。', goal: 1, progress: s => sumObj(s.delve && s.delve.up), anchor: '[data-delve-upg]' },
    ],
    // v5.2.11（12-13 ch11 预校准）：原 6 项全是快项（解锁/注入/买升级）→ 推进日=手速。
    //   daily2 换成 chEp 产量闸当节奏锚；hidden 的「走到 20 层」是天然的第二慢项。
    // v5.2.11（12-13 ch11 预校准 · 第二个语义错）：`S.delve.xp` 是**本级经验条**
    //   （`levelNeed(depth)` 满了就扣掉并把 depth+1），不是层数。旧职守拿 xp 当「深度」，
    //   于是进度会在每次升级时被打回 0 ——「深度十层」「走到 20 层」两条永远判不完成。
    //   层数真源是 `S.delve.depth`。同时「首次注入」把门槛改成「深度 ≥1 或经验 >0」，
    //   避免只注入了一部分（xp 有值但不足一级）时判死。
    daily: [
      // v5.2.13（12-14 第 6 轮链式 · ch11 慢 118 天的真因）：原「深度十层」是**跨章绝对量**，
      //   而深潜深度由 VS 供给驱动（每层 levelNeed 递增），链式实测 D276 时 chEp 闸就清了，
      //   整章却拖到 D482 —— 卡的就是第 10 层（D1 深度=1，D200=6、D300=7、D400=9）。
      //   按既定口径「改职守、不动门控」：深度项改成**章内增量**（本章再下潜 2 层，≈D100），
      //   绝对层数留给 hidden（20 层，永不参与推进）；节奏锚回到 chEp。
      { name: '再下潜两层', desc: '本章把深潜再推进两层。', goal: 2, progress: delta('delveDepth', s => ((s.delve && s.delve.depth) || 0)), anchor: '[data-delve-inject]' },
      // 闸值标定（v5.2.11 ch11 实测）：1.0e12 在 D≈130 就被清掉，真正决定推进日的是
      //   「深度十层」（D293）；该日 chEp 已达 13.3T。要让天数回到 360~384，闸必须压过深度项：
      //   实测 chEp D250=7.49T、D280=10.92T、D290=13.32T（≈0.15T/天且在加速）→ 2.6e13 ≈ D370。
      // 四跑 2.6e13 → D345（还差 25 天）。尾段 cps 稳定在 5e8 → chEp 近似线性 +3e11/天
      //   （D320=1.85e13、D340=2.46e13）→ 3.4e13 ≈ D372。
      // v5.2.13（第 6 轮链式，深度项已改章内增量）：实测 chEp D360=15.6T、D372=16.9T、
      //   D384=18.5T（≈1.1T/天）→ 取 1.72e13（预计 D373）。
      // v5.2.15（第 9 轮 · ch10 定稿后的真实长跑曲线）：ch11 实测 D300=1.11e14、D340=2.13e14、
      //   **D360=2.52e14、D372=2.85e14**、D384=3.24e14（≈2.8e12/天，近线性）→ 取 2.85e14 落 D372。
      //   （探测用的 1.2e15 一直跑到 D528，整章慢 156 天——再次证明晚期章只能按实测点定，不能外推。）
      { name: '虚空的胃口', desc: '让本章的产出堆到 285 万亿。', goal: 2.85e14, progress: s => chEp(s), anchor: '[data-delve-inject]' },
    ],
    hidden: { name: '虚空之心', desc: '在深潜里走到 20 层。外面什么都没有，只有你自己的回声。', goal: 20, progress: s => ((s.delve && s.delve.depth) || 0), anchor: '[data-delve-inject]' },
  }],
});

// 奖励额度：只发本章玩法主资源（base 发 EP）。
const PRIMARY_REWARD = Object.freeze({
  abyss: { guide: [200, 400, 800], daily: 150, hidden: 1500 },
  pets: { guide: [10, 20, 40], daily: 8, hidden: 100 },
  religion: { guide: [20, 30, 50], daily: 20, hidden: 120 },
  star: { guide: [100, 300, 800, 2000], daily: 150, hidden: 3000 },
  mirror: { guide: [10, 20], daily: 10, hidden: 80 },
  delve: { guide: [5, 10], daily: 5, hidden: 40 },
});

function tierOf(chapter, gameplay) {
  const list = CHAPTER_RHYTHM.filter(c => !c.legacy && c.featured === gameplay && c.chapter <= chapter);
  return Math.max(0, list.length - 1);
}

function buildChapterTasks(chapter) {
  const rhythm = rhythmOf(chapter);
  if (!rhythm || !rhythm.featured) return [];
  const gameplay = rhythm.featured;
  const meta = GP_META[gameplay];
  const tiers = BLUEPRINTS[gameplay] || [];
  const tier = Math.min(tierOf(chapter, gameplay), tiers.length - 1);
  const bp = tiers[tier];
  if (!bp) return [];
  const rewards = PRIMARY_REWARD[gameplay] || { guide: [], daily: 1, hidden: 1 };
  const out = [];
  bp.guide.forEach((g, i) => {
    const id = `ch${chapter}_guide${i + 1}`;
    out.push({
      id, chapter, kind: 'guide', name: g.name, desc: g.desc,
      goal: g.goal, progress: g.progress,
      requires: i > 0 ? [`ch${chapter}_guide${i}`] : [],
      reward: { res: meta.primary, amount: rewards.guide[tier] || rewards.guide[0] || 1 },
      guide: { tab: meta.tab, anchor: g.anchor },
    });
  });
  bp.daily.forEach((d, i) => {
    out.push({
      id: `ch${chapter}_daily${i + 1}`, chapter, kind: 'daily', name: d.name, desc: d.desc,
      goal: d.goal, progress: d.progress, requires: [],
      reward: { res: meta.primary, amount: rewards.daily },
      guide: { tab: meta.tab, anchor: d.anchor },
    });
  });
  // v5.2.1（用户 12-11 反馈 2）：本章累计产出 EP 只作为晋升面板 / 晋升的解锁条件
  //   （prestigeGateOpen → prestigePanelVisible / canPrestige），不再生成 ch{N}_body 职守，
  //   不参与 ceil(总数 × 5/7) 的晋升任务计数。
  out.push({
    id: `ch${chapter}_hidden`, chapter, kind: 'hidden', name: bp.hidden.name, desc: bp.hidden.desc,
    goal: bp.hidden.goal, progress: bp.hidden.progress, requires: [], hidden: true,
    reward: { res: meta.primary, amount: rewards.hidden },
    guide: { tab: meta.tab, anchor: bp.hidden.anchor },
  });
  return out;
}

// 13~18 章 legacy 职守（5.3 不重排；保留原内容抓手）。
const LEGACY_TASKS = [
  // v5.2.1：ch13 的「累计产出 EP」职守下线后补一条真实内容抓手，保持每章都有晋升前置职守。
  { id: 'ch13_pact', chapter: 13, name: '落座', goal: 1, progress: s => sumObj(s.mirror && s.mirror.seen), desc: '在镜像议会里坐上一次' },
  { id: 'ch14_war', chapter: 14, name: '战争的算法', goal: 1, progress: s => sumObj(s.mirror && s.mirror.techs), desc: '研究算力战争' },
  { id: 'ch15_peace', chapter: 15, name: '不存在的咖啡', goal: 60, progress: s => s.faith || 0, desc: '积累信仰' },
  { id: 'ch16_newborn', chapter: 16, name: '新生', goal: 60, progress: s => s.faith || 0, desc: '积累信仰' },
  { id: 'ch17_omniscient', chapter: 17, name: '全知', goal: 90, progress: s => s.faith || 0, desc: '积累信仰' },
  { id: 'ch17_sync_h', chapter: 17, hidden: true, name: '封存的回响', goal: 1, progress: s => (faithSyncedAny(s) ? 1 : 0), desc: '把一整纪的故事封存、同步、再看一遍。', reward: { kind: 'pp', amount: 4 } },
  { id: 'ch18_beyond', chapter: 18, name: '超越', goal: 1, progress: s => (((s.buildings || {}).end_shrine || 0) >= 1 || (s.tech && s.tech.true_end) || (s.prestige || 0) >= 300) ? 1 : 0, desc: '立起终焉圣所或研究真实结局' },
];

export const CHAPTER_TASKS = Object.freeze([
  ...Array.from({ length: 12 }, (_, i) => buildChapterTasks(i + 1)).flat(),
  ...LEGACY_TASKS,
]);

export const TASKS_BY_CHAPTER = (() => {
  const map = new Map();
  for (const t of CHAPTER_TASKS) {
    if (!map.has(t.chapter)) map.set(t.chapter, []);
    map.get(t.chapter).push(t);
  }
  return map;
})();

// 晋升经济准入门槛：与本章 EP 目标同源（前五章保留历史口径，6 章起不再单独设门槛）。
export const PRESTIGE_GATES = Object.freeze(Object.fromEntries(
  [1, 2, 3, 4, 5].map(ch => [ch, (rhythmOf(ch)?.epTarget || 0) / 2]).filter(([, v]) => v > 0),
));

export function prestigeGate(chapter) {
  return Number(PRESTIGE_GATES[parseInt(String(chapter), 10)] || 0);
}

// 本章已累计产出（晋升清零 runEarned 不影响）
export function chapterEp(s = {}) {
  return Math.max(0, (Number(s.allTimeEp) || 0) - (Number(s.chEpStart) || 0));
}

export function chapterTasks(chapter) {
  return TASKS_BY_CHAPTER.get(parseInt(String(chapter), 10)) || [];
}
