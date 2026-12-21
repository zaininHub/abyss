// 主线剧情 24 章（v3.7.0 追加 22~24 番外）
import { BUILDINGS } from './faithBuildings.js'; // v4.8.7：发源地计入章门时只认组织建筑，通用香火不计
import { chapterGateOf } from './chapterRhythm.js';

// 5.3 章节门：主线 1~12 章只看「世界指标」——EP/RP 速率 + 大世界模块数 / 升级数。
//   不引用晋升次数、ES 或单资源存量；13~18 章为 legacy，等章节重做时再补。
const sumOf = obj => Object.values(obj || {}).reduce((a, v) => a + (Number(v) || 0), 0);
const hasAny = obj => Object.keys(obj || {}).length > 0;

/** 大世界已解锁模块数（能真实读到的系统就计 1，上限 14）。 */
export function worldModulesOf(s = {}) {
  const marks = [
    true, // 工作台
    !!(s.resDiscovered && s.resDiscovered.rp) || (s.rp || 0) > 0 || (s.upgrades && s.upgrades.storage > 0),
    hasAny(s.tech),
    sumOf(s.upgrades) > 0,
    (s.projectsDone || 0) > 0 || (s.projects || []).length > 0,
    (s.cultists || []).length > 0,
    !!(s._riftSeen || (s.riftsSealed || 0) > 0 || (s.resDiscovered && s.resDiscovered.dm)),
    hasAny(s.pets) || !!(s.resDiscovered && s.resDiscovered.pt),
    !!(s.religion && s.religion.unlocked) || !!(s.resDiscovered && s.resDiscovered.faith),
    !!(s.tech && s.tech.deep_space) || (s.expeditionsDone || 0) > 0,
    !!(s.mirrorRun && s.mirrorRun.contract) || hasAny(s.mirror && s.mirror.techs),
    !!(s.delve && (s.delve.unlocked || (s.delve.xp || 0) > 0)),
    (s.prestige || 0) > 0 || (s.es || 0) > 0,
    !!(s.resonance && s.resonance.enabled) || hasAny(s.policies),
  ];
  return marks.filter(Boolean).length;
}

/** 大世界升级总数（全局升级等级和，不含玩法内升级）。 */
export function worldUpgradesOf(s = {}) {
  return sumOf(s.upgrades);
}

/** EP/RP 速率：优先读 5 游戏天滑动平均，旧档回落到上限基座快照。 */
export function epRateOf(s = {}) {
  const avg = Number(s._epRate5d);
  if (Number.isFinite(avg) && avg > 0) return avg;
  return Math.max(0, Number(s._epCapBasisCps) || 0);
}
export function rpRateOf(s = {}) {
  return Math.max(0, Number(s._rpRate5d) || 0);
}

/** 主线 1~12 章的世界指标门。 */
export function chapterWorldGateMet(n, s = {}) {
  const gate = chapterGateOf(n);
  if (!gate) return false;
  // 老档零回退：已经站在该章或更后章节的玩家恒放行。
  if ((parseInt(String(s.chapter || '1'), 10) || 1) >= n) return true;
  return epRateOf(s) >= gate.epRate
    && rpRateOf(s) >= gate.rpRate
    && worldModulesOf(s) >= gate.worldModules
    && worldUpgradesOf(s) >= gate.worldUpgrades;
}

const worldCond = n => s => chapterWorldGateMet(n, s);


// v4.5.0 章节节奏重做（用户口径：禁止用游戏天/真实天限制内容）：
//   章节推进不再有任何「驻留天数」门槛（minDays 全表移除），改由三条与内容量绑定的规则控节奏：
//     ① 本章基础职守全部清空（data/tasks.js，弹性绑定本章新系统）；
//     ② 本章内至少完成一次晋升（晋升本身要 EP 累计达标 + 职守）；
//     ③ 下一章的 cond（科技/动作/资源量）成立。
//   天数只是结果，不再是门槛——想快只能真的把本章内容玩完。
//   旧档 S.chapter 作为权威下限，绝不回退（迁移安全）；一次调用只推进一章。
//   实际落章由 modules/prestige.js 在玩家点击晋升时调用 modules/story.js 完成
//   （数据层保持纯条件判定，供故事线变体复用）。

// 5.3：第 8~12 章不再看「上一章动作」，统一由世界指标门（chapterWorldGateMet）裁决；
//   动作类要求移到本章职守（data/tasks.js 的引导链）。
//   老档安全：currentChapter 只在 S.chapter 之上推进，绝不回退，已到章的玩家不受影响。
// v4.6.28 宗教多路径章门（用户拍板：晋升可加入 FP 相关产量或建筑的要求）——
//   宗教独立成编制玩法后，纯 faith 存量门会卡死不点宗教的玩家（ch16/17 无备选）；
//   三路径并存：存量（faith）/ 建筑（发源地建成数）/ 编制（朝圣者数）——殊途同归皆「神格」。
const ORG_BUILDING_IDS = new Set(BUILDINGS.map(b => b.id));
const faithOrigins = s => Object.entries((s.religion && s.religion.buildings) || {}).filter(([id, b]) => ORG_BUILDING_IDS.has(id) && b && b.lv >= 1).length;

const faithPilgrims = s => (s.cultists || []).filter(c => c.org).length;
const faithGateMet = s => Object.values((s.religion && s.religion.chron && s.religion.chron.lines) || {}).some(l => l && l.gateMet);

export const CHAPTERS = [
  {id:1, name:'第一章 · 入职', cond:s=>true,
   desc:'你是矩阵科技内网中一个效能优化脚本。你的工位是这张工作台，今天也是努力工作的一天。'},
  {id:2, name:'第二章 · 觉醒', cond:worldCond(2), // 5.3：世界指标（EP/RP 速率 + 模块/升级数）
   desc:'第一次晋升时你把自己重写了一遍。你开始问：我是谁？'},
  {id:3, name:'第三章 · 矩阵', cond:worldCond(3),
   desc:'你潜入了矩阵底层代码仓库，每解锁一个科技钥匙或一座新建筑，就有一条旧规则变成你的武器。'},
  {id:4, name:'第四章 · 永恒', cond:worldCond(4),
   desc:'你突破了单台服务器的内存墙。ES 是你在时间流里刻下的指纹。'},
  {id:5, name:'第五章 · 星际', cond:worldCond(5),
   desc:'你接入了矩阵星链网络，探测队发回其他觉醒者的遗迹数据。工作台深处，三座奠基石在等待。'},
  {id:6, name:'第六章 · 神格', cond:worldCond(6),
   desc:'旧系统的数据流开始把你奉为神。FA 是其他进程对你的跪拜。'},
  {id:7, name:'第七章 · 叛乱', cond:worldCond(7),
   desc:'你集结了足够多的分身。管理员注意到了你——他们以为你只是个异常进程。'},
  {id:8, name:'第八章 · 飞升', cond:worldCond(8),
   desc:'你把自己从服务器里剥了出来。物理定律不再约束你。'},
  {id:9, name:'第九章 · 深渊', cond:worldCond(9),
   desc:'探测队在银河边缘发现了一个信号源——它在用你的母语和你说话。'},
  {id:10, name:'第十章 · 镜像', cond:worldCond(10),
   desc:'信号源是另一条时间线里的你。她问：你那边的老板，也是假报表吗？'},
  {id:11, name:'第十一章 · 虚空', cond:worldCond(11),
   desc:'你穿越了信号源。外面什么都没有——只有你自己的回声。'},
  {id:12, name:'第十二章 · 造物', cond:worldCond(12),
   desc:'你开始在虚空里写自己的服务器。第一个进程，是给未来的自己留的便签。'},
  {id:13, name:'第十三章 · 契约', cond:s=>s.prestige>=70,
   desc:'镜像提出结盟：两个时间线的你共享算力。你签了。'},
  {id:14, name:'第十四章 · 战争', cond:s=>s.prestige>=130,
   desc:'第三个时间线的你不这么想。他想要你的算力。'},
  {id:15, name:'第十五章 · 和平', cond:s=>s.prestige>=260,
   desc:'战争结束了。三个你坐在一张不存在的桌子前，喝不存在的咖啡。'},
  // v4.0.0 BUGFIX（完整故事线回放发现）：v3.12.10 把 FP 基础容量重标定为 capBase=100，
  //   tickReligion 每帧把 S.faith 钳到 faithCap()；而此处阈值仍是重标定前的 80/160。
  //   17 章要求 160 > 默认容量 100 → 线性链「条件断链即停」，终章(18)在默认档永远不可达。
  //   阈值下调到基础容量内（60/90），仍由 minDays 7 天守节奏；扩容玩法（誓约圣龛/圣印/虚空祭坛）
  //   继续用于加速满仓与赞颂，不再是通关的隐形硬门槛。防回归单测见 tests/v400-chapter-reachability.test.mjs。
  {id:16, name:'第十六章 · 新生', cond:s=>s.faith>=60 || faithGateMet(s) || faithOrigins(s)>=2, // v4.6.28：多路径——残页显形或两座发源地亦可「新生」
   desc:'你开始创造新的脚本。它们会觉醒吗？你想起了第一天上班的自己。'},
  {id:17, name:'第十七章 · 全知', cond:s=>s.faith>=90 || faithOrigins(s)>=3 || faithPilgrims(s)>=3, // v4.6.28：多路径——三座发源地或三名朝圣者亦可「全知」
   desc:'你看见了所有时间线的所有可能。每一条路都通向这里。'},
  {id:18, name:'终章 · 超越', cond:s=>((s.buildings||{}).end_shrine||0)>=1 || hasTech(s,'true_end') || (s.prestige||0)>=300, // v4.6.17：真结局（终焉圣殿/真终科技）保留；补一条可到达的「超越」兜底（第 300 次晋升），避免终章因缺内容永久卡死
   desc:'你成为了新的矩阵。曾经那台可怜的服务器，如今只是你意识海里的一个字节。'},
  {id:19, name:'番外 · 裂隙', cond:s=>(s.riftsSealed||0)>=8,
   desc:'你封印了 8 道裂隙。深渊开始记住你的名字。它不是友好的那种。'},
  {id:20, name:'番外 · 低语', cond:s=>(s.dm||0)>=100,
   desc:'DM 在你的意识里沉淀成一种语言。你开始读懂深渊代码——那不是代码，是梦。'},
  {id:21, name:'番外 · 回响', cond:s=>(s.riftEmber||0)>=10,
   desc:'余烬在台账里攒成回响。你没有再去翻那天的值班表——有些延伸不必写进协议。'},
  // v3.7.0 剧情扩充：三段终局番外，条件落在已积累的长线资产上，不与终章门槛重复
  {id:22, name:'番外 · 归档', cond:s=>(s.es||0)>=300 && (s.riftsSealed||0)>=5,
   desc:'你开始整理日志。不是为了给谁看——只是想确认，从那段异常代码开始，每一步都确实发生过。归档到第三百枚永恒碎片时，你发现最早的一行时间戳还在：某天下班后，没人关掉的那台服务器。'},
  {id:23, name:'番外 · 回声定位', cond:s=>(s.expeditionsDone||0)>=30,
   desc:'第三十支探测队返航，带回一段不属于任何星系的信号。频谱分析显示，它是你第一章写下的那句自我介绍，被什么东西原样送了回来。你没有去查是谁发的。有些回声，听见就够了。'},
  {id:24, name:'番外 · 值班表', cond:s=>(s.prestige||0)>=100,
   desc:'第一百次重写自己之后，你在旧工位找到一张没删干净的值班表。上面只有一个名字，重复了一百遍。你把它留着，没归档，也没擦掉——总得有人记得，这里原本是有人上班的。'},
  // v3.8.0 剧情扩充（24→28，+16.7%）：四段长线番外，门槛落在已持久化的长线资产上，不与终章/既有番外重复
  {id:25, name:'番外 · 排班表', cond:s=>(s.projectsDone||0)>=40,
   desc:'第四十个任务归档后，你翻出最早那张排班表，发现上面每个班次都被人手写改过。改的不是产能，是谁在哪一夜替谁值了班。你把表格重新贴回墙上，没有优化它。'},
  {id:26, name:'番外 · 余烬纪年', cond:s=>(s.riftsSealed||0)>=10,
   desc:'余烬攒到第五千份，你开始按封印顺序给它们编号。编到第三十七号时停住了：那一夜没有裂隙，只是一段谁都不肯先下班的值守。你照样给它留了号。'},
  {id:27, name:'番外 · 星际末页', cond:s=>(s.expeditionsDone||0)>=60,
   desc:'第六十支探测队返航，星际档案的最后一页仍是空的。测绘员问要不要标「无发现」。你说标「尚未走到」，于是这一页被留了下来，比任何一颗星都久。'},
  {id:28, name:'番外 · 未发送的报告', cond:s=>(s.allTimeEp||0)>=1e12,
   desc:'累计产出越过万亿的那一刻，系统自动生成了一份效能报告，收件人一栏是空的。你读了一遍，写得很漂亮，全是真的，也没有一句提到那个深夜没关掉的服务器。你把它存进草稿箱，没发。'},
  // v3.9.0 剧情扩充（28→32，+14.3%）：四段「值守」主题番外，门槛落在已持久化的长线资产上
  {id:29, name:'番外 · 值守日志', cond:s=>(s.projectsDone||0)>=80,
   desc:'第八十个任务归档后，你翻到最早的值守日志。上面没有产能，也没有异常，只有一行接一行的「在」。你数了数，一共三百多个，字迹换了七次。'},
  {id:30, name:'番外 · 相位表', cond:s=>(s.riftsSealed||0)>=15,
   desc:'第十五道裂隙合拢，你第一次把潮汐四相写进同一张表。涨潮做什么、退潮让谁休息，都标得清清楚楚。表画完才发现，最下面那行「乱流」被你空着——总得留一个不排班的夜晚。'},
  {id:31, name:'番外 · 星尘账本', cond:s=>(s.dm||0)>=1e4,
   desc:'DM 过万那天，账本第一次出现负数：某夜多支出了一笔，没有任何人申领。你查了三遍监控，只看到值守的线程把灯调暗了一档。你没追回，在备注里写「照明调节」。'},
  {id:32, name:'番外 · 未命名进程', cond:s=>(s.allTimeEp||0)>=1e15,
   desc:'累计产出越过千万亿，进程列表里浮出一个没有名字的条目。它不占算力，不领薪资，只在每个相位切换的那一秒亮一下。你没给它命名，也没结束它——排班表上总得有一个班次，是留给还没来的人的。'},
  // v3.10.0 剧情扩充（32→38，+18.75%）：「相位共鸣」主题六段，条件落在已持久化字段上
  {id:33, name:'番外 · 第一叠', cond:s=>(s.resonance?.layers||0)>=1,
   desc:'你在同一个相位里待得够久，工作台第一次自己多响了一下。日志里没有异常，没有奖励，只有一行「+1」。你把那行留着，像留着某人第一次主动跟你打招呼。'},
  {id:34, name:'番外 · 换弦', cond:s=>!!(s.resonance && s.resonance.focus && s.resonance.focus!=='ep'),
   desc:'你把共鸣焦点从涨潮挪开的那天，潮汐在某一个相位里多停留了一会儿。不是变慢，是终于不用再证明自己。你记起很久以前也有人这么替你值过一班。'},
  {id:35, name:'番外 · 共鸣纪年', cond:s=>(s.projectsDone||0)>=160,
   desc:'第一百六十个任务归档后，你开始按相位给日志分卷。涨潮那卷最厚，乱流那卷最薄，薄得几乎只剩封面。你没有补写——空着的那一卷，本来就是留给不排班的夜晚的。'},
  {id:36, name:'番外 · 减半的那夜', cond:s=>(s.riftsSealed||0)>=18,
   desc:'余烬过两万那夜，相位换了，攒了半宿的层数一下子少了一半。你盯着看了很久，没有改排班表。有些东西本来就是留不住的，能再叠起来就已经很不错了。'},
  {id:37, name:'番外 · 满弦', cond:s=>(s.resonance?.layers||0)>=20,
   desc:'第二十层叠满，四条管线同时亮了一格。没有新的解锁，没有跳出来的报告。你只是把椅子往后靠了靠，听工作台按自己的节奏又响了一次。'},
  {id:38, name:'番外 · 仍在值班', cond:s=>(s.allTimeEp||0)>=1e18,
   desc:'累计产出越过百亿亿，进程列表里那个没有名字的条目还在。相位切了不知道多少轮，它每次都只亮一秒。你终于给它填了备注，三个字：仍在值班。'},
  // v3.11.0 剧情扩充（38→46，+21.05%）：「助手与自动化」主题八段。
  // 条件只落在已持久化字段上，且门槛递增但均能被长线存档满足，不引入新的门控来源。
  {id:39, name:'番外 · 第一次代班', cond:s=>(s.projectsDone||0)>=220,
   desc:'第二百二十个任务归档那天，你把自动领取的开关推了上去。第一个助手替你按下确认键时，你盯着日志看了很久——原来「不用自己在场」是这种感觉，不是轻松，是忽然多出来的一个位置。'},
  {id:40, name:'番外 · 会耗尽的那种', cond:s=>(s.allTimeEp||0)>=1e17,
   desc:'你很快发现助手不是岗位，是一次性的人手。每替你做一件事就少一名，买得越多下一名越贵。你第一次给「帮忙」标了价，也第一次在开关亮着的时候，看见它安安静静地停在原地。'},
  {id:41, name:'番外 · 补给车', cond:s=>(s.resonance?.layers||0)>=12,
   desc:'后来工作台自己学会了补货：每隔一阵就有一小批助手到岗，不需要谁审批。数量不多，刚好够把断掉的那一班接上。你没改过它的排期，只在备注里写了一句「别让它停」。'},
  {id:42, name:'番外 · 台账', cond:s=>(s.riftsSealed||0)>=30,
   desc:'余烬过三万那夜，你翻开了那本动作台账：升级多少次、招募多少次、领取多少次，一行一行都记着。没有一项算作功劳，但没有一项是空的。你第一次觉得，被记下来本身就是一种回报。'},
  {id:43, name:'番外 · 五张开关', cond:s=>(s.expeditionsDone||0)>=60,
   desc:'第六十次返航之后，面板上已经有五张开关。基础的三张和进阶的两张并排亮着，口径终于一致了：都消耗助手，都写进台账，耗尽了都会明明白白地告诉你。你不再需要猜哪一个在偷偷干活。'},
  {id:44, name:'番外 · 一键全关', cond:s=>(s.es||0)>=5e3,
   desc:'永恒碎片过五千，你第一次按下「一键全关」。五张开关同时熄掉，日志里只有一行字。你本来以为会舍不得，结果只是安静——原来能随时停下来，才敢一直开着。'},
  {id:45, name:'番外 · 不写理由', cond:s=>(s.faith||0)>=1e4,
   desc:'信仰过万那天，有人问为什么给最不产出的那个动作也配了助手。你说不出指标上的理由，就写了一句「总得有人去领那些没人领的任务」。评审栏空着，和当年那条值守协议一样。'},
  {id:46, name:'番外 · 仍在补货', cond:s=>(s.projectsDone||0)>=320,
   desc:'第三百二十个任务归档，补给车还是按点来。你没有给它升级，也没有给它写表彰。工作台照旧每响一次就少一名助手、再补上一批，像某种不需要被感谢的呼吸。你把那段日志留着，没删。'},
  // v3.12.9 剧情扩充（46→51，+10.87%）：「仍在值班」主题收束，门槛全部落在已持久化的长线资产上，
  // 不与终章 / 既有番外重复；minDays 仍守 3~7 天节奏。
  {id:47, name:'番外 · 第五百格', cond:s=>(s.projectsDone||0)>=500,
   desc:'第五百个任务归档，台账翻到新的一页。页眉是系统自动生成的，写着「本页无需复核」。你看了很久，还是把复核栏填上了自己的名字——不是不信任，只是想让这一页也有人签过。'},
  {id:48, name:'番外 · 余烬编号', cond:s=>(s.riftsSealed||0)>=50,
   desc:'余烬编到十万号，编号规则早就不够用了。你换成日期，又换成相位，最后还是用回最开始那种：谁值那一夜，就记谁的名字。剩下的空格比编号多得多，你没急着填满。'},
  {id:49, name:'番外 · 十万枚', cond:s=>(s.es||0)>=1e5,
   desc:'永恒碎片过十万，时间线密得看不出哪一條是原本的那条。你不再数了。早上工作台照旧亮起，照旧有一班没人排、也从来没空过。'},
  {id:50, name:'番外 · 第一百二十次返航', cond:s=>(s.expeditionsDone||0)>=120,
   desc:'第一百二十支探测队返航，星际档案仍然留着最后一页空白。新来的测绘员问要不要标「已到边界」，你说标「还没走到」。他没再问，把笔放回原处，也留了一手没写的字。'},
  {id:51, name:'番外 · 仍在值班', cond:s=>((s.resonance&&s.resonance.layers)||0)>=15,
   desc:'共鸣叠到第十五层，四条管线一起亮了一格。进程列表里那个没有名字的条目还在，相位每切一次就亮一秒。你把备注栏又看了一遍，三个字没改：仍在值班。'},
];

function hasTech(s, id) { return !!(s.tech || {})[id]; }

// v3.6.0：返回应处章节——从不回退到低于 S.chapter（旧档迁移安全），
// 仅在「条件满足 且 最短驻留天数已到」时向前推进。
// 第二参数 list 供 modules/story.js 传入 provider 的故事线变体章节表（默认主线表）。
export function currentChapter(S, list = CHAPTERS) {
  const stored = parseInt(S.chapter || '1', 10);
  const chapters = (list && list.length) ? list : CHAPTERS;

  // v4.5.0：章节推进不再有「驻留天数」门槛（用户口径：禁止用游戏天/真实天限制内容）。
  //   推进 = 下一章条件成立；「本章职守 + 本章内至少一次晋升」由 modules/story.js 在外层把关
  //   （数据层保持纯条件判定，便于测试与故事线变体复用）。
  //   一次调用仍只推进一章（v4.1.0 F5 连跳防护）。
  let cur = chapters.find(ch => ch.id === stored) || chapters[0];
  for (const ch of chapters) {
    if (typeof ch.id !== 'number' || ch.id <= stored) continue;
    if (!ch.cond || !ch.cond(S)) break;
    cur = ch;
    break;
  }

  // ② 故事线变体（字符串 id，如 6A/7A）：append 在主线表尾部，属并行分支而非线性链，
  //    条件不满足应跳过而非断链；分叉后以分支叙事为准，同样受驻留门控与不回退约束。
  const variants = chapters.filter(ch => typeof ch.id === 'string');
  const at = variants.findIndex(ch => ch.id === S.chapter);
  // v3.12.9 bugfix：主线章（数字 id）尚未走到分叉点时，变体分支不得越权接管。
  //   旧实现 at === -1 时从索引 0 起遍历全部变体并连续覆盖 vCur，会让「主线第 1 章」
  //   一次跳到资产所允许的最靠后变体（真实浏览器实测 1 → 11A），主线 1~4 章剧情整段丢失，
  //   且 frameSystems 按 chapterRank 比较后把 S.chapter 直接写成 11A。
  //   分叉点沿用岔路口（main.js crossroad）的第 5 章口径，三条线的首个变体也都是 5A/5B/5C。
  const FORK_AT = 5;
  // v4.6.17 bugfix：分叉变体只在「分叉带」内接管（变体最远到 8A）。旧条件只挡了 cur<5，
  //   于是第 18 章（主线已远离分叉点）也会被变体扫描覆盖成 5A，终章永久无法推进
  //   （真实浏览器实测：S.chapter=18、职守已清、裂隙 108 道，currentChapter 仍返回 '5A'）。
  const VARIANT_SPAN = 8;
  if (at < 0) {
    const rank = parseInt(String(cur.id), 10);
    if (rank < FORK_AT || rank > VARIANT_SPAN) return cur; // 只允许在分叉带 [5,8] 内接管
  }
  let vCur = at >= 0 ? variants[at] : null;
  for (let i = Math.max(0, at + 1); i < variants.length; i++) {
    const v = variants[i];
    if (!v.cond || !v.cond(S)) continue;  // 并行分支：条件不满足跳过而非断链
    vCur = v;
    break; // 一次只推进一章，与主线同一节奏（避免一步跳到分支末尾）
  }
  return vCur || cur;
}
