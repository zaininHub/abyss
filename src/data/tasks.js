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
const faithEra2 = s => {
  const l = s.religion && s.religion.chron && s.religion.chron.lines && s.religion.chron.lines.zhongtu;
  return !!(l && (l.eraIdx || 0) >= 1);
};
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
        { name: '虔诚的回声', desc: '让信仰攒到 1500。', goal: 1500, progress: s => Math.floor(s.faith || 0), anchor: '[data-religion-temple]' },
      ],
      daily: [
        { name: '圣所再升一级', desc: '把圣所升到 2 级。', goal: 2, progress: s => ((s.religion && s.religion.temple) || 0), anchor: '[data-religion-temple]' },
        // v5.2.8：原 daily2「赞颂一次」要求 FP ≥ 80% 满仓，实测 ch3 的 faith 在 cap 的 1%~57%
        //   之间波动（D350 峰值 3209/4300），且 devotion 全程 0 —— 不可靠。
        //   换成产量闸（epTarget × 0.4 ≈ 6.8e7）：实测 ch3 chEp D300=47.5M、D350=60.8M、
        //   D400=73.4M → 6.8e7 落在 D360~380，把整章节奏锚回 360~384。
        // v5.2.9（12-12 ch3 第三次标定）：门槛从 6.8e7 下调到 5.1e7。
        //   旧口径基于「旧自动玩家」的 chEp 曲线（D300=47.5M、D350=60.8M），换成会花 RP、
        //   会止损转化器的新玩家后 chEp 曲线整体下移（D361=4.92e7、D401=5.75e7，≈2.1e5/天），
        //   6.8e7 要拖到 D446。5.1e7 → 落在 D≈370（目标 360~384）。
        { name: '信仰的产能', desc: '让本章的产出堆到 5400 万。', goal: 5.4e7, progress: s => chEp(s), anchor: '[data-religion-temple]' },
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
        { name: '神格的产能', desc: '让本章的产出堆到 3 亿 1000 万。', goal: 3.1e8, progress: s => chEp(s), anchor: '[data-religion-temple]' },
      ],
      hidden: { name: '静默的积累', desc: '让本章的产出堆到 3 亿 3500 万。没有人要求你留下这么久。', goal: 3.35e8, progress: s => chEp(s), anchor: '[data-religion-temple]' },
    },
    {
      guide: [
        { name: '圣所八级', desc: '把圣所升到 8 级，祈祷声盖过风扇。', goal: 8, progress: s => ((s.religion && s.religion.temple) || 0), anchor: '[data-religion-temple]' },
        // v5.2.11（12-13 ch9 首跑实锤 · 又一个「职守撞产品结构」）：
        //   「三座发源地」结构性不可达，两道硬墙叠加：
        //   ① 发源地行的渲染门是 `showOrg = !!splitOrg`，且**每条线只能营建已归你名下的那一座**
        //      （`locked = splitOrg !== b.org` → 另一座直接「已封存」）→ 三条线合计上限 3 座，
        //      且每线必须先分宗到对应组织；
        //   ② 造价阶梯按线递增：中土 2000 / 欧陆 15000~40000 / 西部 100000~260000 FP，
        //      而 FP 上限 = capBase(100)+初誓(4000)+圣龛 20 级(≈1.84e4)+圣印 ≈ **2.25e4** ——
        //      西部发源地比整个 FP 上限还贵一个数量级，永远买不起。
        //   实测 ch9 跑到 D628：buildings 只有 xuelang（中土 Lv3）一座达标，ak 职守在 5/7 门槛上死掉。
        //   按既定口径「改职守、不动门控」：换成同一条产线里的圣所阶梯（本章实测已到 Lv19）。
        { name: '圣所十二级', desc: '把圣所升到 12 级，让祈祷声传得更远。', goal: 12, progress: s => ((s.religion && s.religion.temple) || 0), anchor: '[data-religion-temple]' },
        { name: '遗物布道', desc: '让组织在对外对决里赢下一次。', goal: 1, progress: s => (faithRivalWin(s) ? 1 : 0), anchor: '[data-split-org]' },
      ],
      // v5.2.11（12-13 ch9 预校准）：圣所十级（累计 3e5×1.55^lv ≈ 3.8e7 EP）在本章 EP 量级下
      //   是**快项**，6 项里只剩「超验三层」一个慢项 → 推进日由信仰周期/手速决定（同 ch4/ch5 的病）。
      //   把 daily1 换成 chEp 产量闸（节奏锚），超验三层保留为宗教侧的慢项；
      //   hidden 的「镜渊开启」换成第二慢项（纪开启要走残页+守望，波动太大，不适合当锚）。
      daily: [
        { name: '深渊的胃口', desc: '让本章的产出堆到 170 亿。', goal: 1.7e10, progress: s => chEp(s), anchor: '[data-religion-temple]' },
        { name: '超验三层', desc: '把超验推到 3 级。', goal: 3, progress: s => (s.transcend || 0), anchor: '[data-religion-transcend]' },
      ],
      hidden: { name: '镜渊开启', desc: '中土战线翻开第二纪。回声比声音更古老。', goal: 1, progress: s => (faithEra2(s) ? 1 : 0), anchor: '[data-rel-paper]' },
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
        { name: '星域的胃口', desc: '让本章的产出堆到 1 亿 1700 万。', goal: 1.17e8, progress: s => chEp(s), anchor: '[data-galaxy]' },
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
        { name: '本章远征三次', desc: '本章再派三支探测队。', goal: 3, progress: delta('expeditionsDone', s => s.expeditionsDone || 0), anchor: '[data-galaxy]' },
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
        { name: '第二颗星', desc: '完成两个星系的探索。', goal: 2, progress: s => sumObj(s.galaxyDone), anchor: '[data-galaxy]' },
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
        { name: '星域的胃口', desc: '让本章的产出堆到 1 亿 9500 万。', goal: 1.95e8, progress: s => chEp(s), anchor: '[data-galaxy]' },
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
        { name: '星区三控', desc: '控制三个星区。', goal: 3, progress: s => sectorsHeld(s), anchor: '[data-sector-attack]' },
        // v5.2.11 实测：chEp 在 ch8 是**跨晋升累计**（晋升会清零 runEarned），D406=17.5G、D621=60.5G。
        //   15.5G ≈ D372（目标中段），晋升锯齿轮带来的 ±10% 由 360~384 窗口吸收。
        { name: '星域的胃口', desc: '让本章的产出堆到 155 亿。', goal: 1.55e10, progress: s => chEp(s), anchor: '[data-galaxy]' },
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
        { name: '造物的胃口', desc: '让本章的产出堆到 52 万亿。', goal: 5.2e13, progress: s => chEp(s), anchor: '[data-galaxy]' },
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
        { name: '契约的胃口', desc: '让本章的产出堆到 17 亿。', goal: 1.7e9, progress: s => chEp(s), anchor: '[data-mirror-contract]' },
      ],
      daily: [
        { name: '本章远征三次', desc: '本章派出三支探测队。', goal: 3, progress: delta('expeditionsDone', s => s.expeditionsDone || 0), anchor: '[data-galaxy]' },
        // 节奏锚（v5.2.11 二轮实测回调）：chEp 在 ch7 是**超线性**的，而且对自动玩家的
        //   RP 出口极敏感——修完「RP 满仓仍开蒸馏」之后整条曲线后移（2.45e9 从 D364 拖到 D399）。
        //   实测 chEp：D350=1.60G、D360=1.71G、D365=1.77G、**D372=1.84G**、D380=1.93G、D390=2.28G。
        //   取 1.85e9 → 落 D≈372（目标中段）。第二慢项 hidden 2.0e9 只作备胎、不参与推进日。
        { name: '镜像的胃口', desc: '让本章的产出堆到 18 亿 5000 万。', goal: 1.85e9, progress: s => chEp(s), anchor: '[data-mirror-war]' },
      ],
      hidden: { name: '另一条时间线也在数钱', desc: '让本章的产出堆到 20 亿。没有人要求你走到这里。', goal: 2.0e9, progress: s => chEp(s), anchor: '[data-mirror-contract]' },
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
        { name: '镜像的席位', desc: '让本章的产出堆到 4.5 万亿。', goal: 4.5e12, progress: s => chEp(s), anchor: '[data-mirror-council]' },
      ],
      hidden: { name: '另一条时间线的账本', desc: '让本章的产出堆到 4.8 万亿。没有人要求你走到这里。', goal: 4.8e12, progress: s => chEp(s), anchor: '[data-mirror-council]' },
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
      { name: '深度十层', desc: '把深潜推到第 10 层。', goal: 10, progress: s => ((s.delve && s.delve.depth) || 0), anchor: '[data-delve-inject]' },
      // 闸值标定（v5.2.11 ch11 实测）：1.0e12 在 D≈130 就被清掉，真正决定推进日的是
      //   「深度十层」（D293）；该日 chEp 已达 13.3T。要让天数回到 360~384，闸必须压过深度项：
      //   实测 chEp D250=7.49T、D280=10.92T、D290=13.32T（≈0.15T/天且在加速）→ 2.6e13 ≈ D370。
      // 四跑 2.6e13 → D345（还差 25 天）。尾段 cps 稳定在 5e8 → chEp 近似线性 +3e11/天
      //   （D320=1.85e13、D340=2.46e13）→ 3.4e13 ≈ D372。
      { name: '虚空的胃口', desc: '让本章的产出堆到 34 万亿。', goal: 3.4e13, progress: s => chEp(s), anchor: '[data-delve-inject]' },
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
