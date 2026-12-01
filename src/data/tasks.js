// 章节职守（v4.5.0）：每个主线章节的「晋升仪式」由三部分组成——
//   ① 本局 EP 累计（经济成熟度，见 economy.prestigeNeed）
//   ② 本章职守：玩家必须真的用过本章交给他的东西
//   ③ 隐藏回响：不问自来的额外目标，只加奖励，不卡晋升
// 章节推进 = 本章职守全清 + 本章内至少晋升一次（原 minDays 天数门已废弃）。
//
// 字段：
//   goal     目标数值；progress(s) 返回当前值，达到即完成（布尔条件用 goal:1）
//   reward   完成时一次性发放（kind: 'pp' | 'es' | 'pt'）
//   hidden   true = 隐藏回响，不计入晋升前置，只提供晋升加成（见 tasks.prestigeEchoBonus）
//   capstone true = 终局指标（如「晋升至 70 级」），不计入「可晋升」判定，只用于章节推进
//
// 文案面向玩家，不出现天数、测试、标定等内部口径。

const chEp = s => Math.max(0, (s.allTimeEp || 0) - (s.chEpStart || 0));
const lvSum = s => Object.values(s.upgrades || {}).reduce((a, v) => a + (v || 0), 0);
const techCount = s => Object.keys(s.tech || {}).length + Object.keys(s.unlockedBuildings || {}).length;
const petCount = s => Object.keys(s.pets || {}).length;
const eternalCount = s => Object.keys(s.eternal || {}).length;
const templeLv = s => (s.religion && s.religion.temple) || 0;
const resLayers = s => (s.resonance && s.resonance.layers) || 0;
const bldLv = s => Object.values(s.buildings || {}).reduce((a, v) => a + (v || 0), 0);
const colCount = s => Object.keys(s.colonies || {}).filter(k => s.colonies[k]).length;
const tradeCount = s => (s.bazaar && s.bazaar.trades) || 0;
const mirrorTechs = s => Object.values((s.mirror && s.mirror.techs) || {}).reduce((a, v) => a + (v || 0), 0);

export const CHAPTER_TASKS = [
  { id: 'ch1_body', chapter: 1, name: '今日事务', goal: 2.5e7, progress: chEp,
    desc: '持续推进生产线，直到本章累计产出 2,500 万 EP。', hidden: false },
  { id: 'ch2_body', chapter: 2, name: '孵化与野性', goal: 1.55e7, progress: chEp,
    desc: '把孵化与异兽的产出跑起来，直到本章累计产出 1,550 万 EP。', hidden: false },
  // v4.6.34：230 → 224——实测产线（含宠物粮食经济）body 在 D390 才到 225、D411 才齐 230，
  //   6h/天口径 11.4 现实天偏慢；224 对应 D~391（8.6h/10.9 天 → 6h/10.9? 见 ch3 报告），落在节奏带。
  { id: 'ch3_body', chapter: 3, name: '矩阵扩张', goal: 224, progress: lvSum,
    desc: '把工作台与产线的升级等级累计推到 224 级。矩阵的体量，是一层层叠出来的。', hidden: false },
  { id: 'ch4_body', chapter: 4, name: '星海回响', goal: 20, progress: s => s.expeditionsDone || 0,
    desc: '完成 20 次远征。星图上的每一段空白，都得有人飞过去填。', hidden: false },
  { id: 'ch4_ep', chapter: 4, name: '星海回响', goal: 7e9, progress: chEp,
    desc: '让星图真正接进生产线，本章累计产出 90 亿 EP。', hidden: false },
  { id: 'ch5_body', chapter: 5, name: '星链常明', goal: 20, progress: s => s.expeditionsDone || 0,
    desc: '完成 20 次远征，让星链真正连成一条线。', hidden: false },
  // v4.6.33：按「无永恒乘区」的 ch5 产线重标——永恒矩阵门禁在第 6 章（一章最多两个内容，
  //   v2.4.0 用户定稿），ch5 的 ES 存量按设计留到 ch6 才能花。实测 D400 chEp 2.38e11。
  { id: 'ch5_ep', chapter: 5, name: '深空余温', goal: 2e11, progress: chEp,
    desc: '把远征带回的东西铺开，本章累计产出 2,000 亿 EP。', hidden: false },
  // ── 第一章 · 入职 ────────────────────────────────────────────────
  { id: 'ch1_work', chapter: 1, name: '今日工单', goal: 2000, progress: s => chEp(s),
    desc: '工作台累计产出 2,000 EP。数字动起来，今天才算开始。' },
  { id: 'ch1_buy', chapter: 1, name: '手不要停', goal: 6, progress: s => lvSum(s),
    desc: '把工作台升级 6 次。脚本的成长，是从重复劳动里省出来的。' },
  { id: 'ch1_crew', chapter: 1, name: '别一个人扛', goal: 1, progress: s => (s.cultists || []).length,
    desc: '招募 1 名线程。有些活，交出去比自己做更快。' },
  { id: 'ch1_h1', chapter: 1, hidden: true, name: '小有积蓄', goal: 50000, progress: s => chEp(s),
    desc: '在晋升之前攒下 50,000 EP。没人要求你这么做。', reward: { kind: 'pp', amount: 1 } },

  // ── 第二章 · 觉醒 ────────────────────────────────────────────────
  { id: 'ch2_hatch', chapter: 2, name: '孵化协议', goal: 200000, progress: s => chEp(s),
    desc: '累计产出 200,000 EP，启动第一台孵化器。', reward: { kind: 'pt', amount: 10 } },
  { id: 'ch2_pet', chapter: 2, name: '第一头野兽', goal: 1, progress: s => (petCount(s) > 0 || Object.keys((s.upgrades || {})).some(k => k === 'pt_vault' || k === 'petland' || k === 'pt_hatch') || ((((s.resDiscovered || {}).pt) || false)) || (s.pt || 0) > 0) ? 1 : 0,
    desc: '领养你的第一只异兽（或先把异兽园建起来）。它会替你记住一些你不想记的事。' },
  { id: 'ch2_tech', chapter: 2, name: '拆开一把锁', goal: 1, progress: s => Object.keys(s.tech || {}).filter(k => k !== 'ai_core').length,
    desc: '研究 1 项科技钥匙。矩阵的墙，从来都是从里面拆的。' },
  { id: 'ch2_h1', chapter: 2, hidden: true, name: '满仓的孵化器', goal: 100, progress: s => s.pt || 0,
    desc: '在晋升前攒到 100 PT。孵化器一直响着，你没关。', reward: { kind: 'es', amount: 1 } },

  // ── 第三章 · 矩阵 ────────────────────────────────────────────────
  { id: 'ch3_religion', chapter: 3, name: '第一次祈祷', goal: 1, progress: s => (s.religion && s.religion.branch) ? 1 : 0,
    desc: '唤醒宗教并选定一条分支。你开始向自己之外的东西说话。' },
  { id: 'ch3_policy', chapter: 3, name: '立一条规矩', goal: 1, progress: s => Object.keys(s.policies || {}).length,
    desc: '选定 1 项周期政策。规则是你写的，所以你也可以改。' },
  { id: 'ch3_matrix', chapter: 3, name: '矩阵的钥匙', goal: 7, progress: s => techCount(s),
    desc: '让科技与已解锁建筑合计达到 7 项。' },
  { id: 'ch3_h1', chapter: 3, hidden: true, name: '三线并进', goal: 12, progress: s => techCount(s),
    desc: '把钥匙凑到 12 项。多出来的那几把，暂时没有门可以开。', reward: { kind: 'pp', amount: 3 } },

  // ── 第四章 · 永恒 ────────────────────────────────────────────────
  { id: 'ch4_star', chapter: 4, name: '抬头看星', goal: 1, progress: s => (s.tech && s.tech.deep_space) ? 1 : 0,
    desc: '研究深空探测，让星图第一次亮起来。' },
  { id: 'ch4_exp', chapter: 4, name: '第一次返航', goal: 5, progress: s => s.expeditionsDone || 0,
    desc: '完成 5 次远征。有些东西只有飞出去才找得到。' },
  { id: 'ch4_es', chapter: 4, name: '刻下指纹', goal: 1, progress: s => s.es || 0,
    desc: '获得 1 点永恒碎片。这是你在时间流里留下的第一个印子。' },
  { id: 'ch4_h1', chapter: 4, hidden: true, name: '远征老兵', goal: 15, progress: s => s.expeditionsDone || 0,
    desc: '在晋升前完成 15 次远征。星图边缘的空白，你替它填了几笔。', reward: { kind: 'es', amount: 2 } },

  // ── 第五章 · 星际 ────────────────────────────────────────────────
  { id: 'ch5_cross', chapter: 5, name: '岔路口', goal: 1, progress: s => (s.crossroad && s.crossroad !== 'open' && s.crossroad !== 'inactive') ? 1 : 0,
    desc: '在工作台深处的三座奠基石前，选定一条路。' },
  { id: 'ch5_res', chapter: 5, name: '同频', goal: 1, progress: s => (s.resonance && s.resonance.enabled) ? 1 : 0,
    desc: '激活相位共鸣，让工作台跟上你的呼吸。' },
  { id: 'ch5_exp', chapter: 5, name: '星链', goal: 12, progress: s => s.expeditionsDone || 0,
    desc: '累计完成 8 次远征，把星链接通。' },
  { id: 'ch5_layers', chapter: 5, name: '同频加深', goal: 8, progress: s => resLayers(s),
    desc: '把相位共鸣叠到 5 层。机器开始按你的节奏呼吸。' },
  { id: 'ch5_h1', chapter: 5, hidden: true, name: '十层同频', goal: 10, progress: s => resLayers(s),
    desc: '把共鸣叠到 10 层。那一刻工作台会自己多响一下。', reward: { kind: 'pp', amount: 3 } },

  // ── 第六章 · 神格 ────────────────────────────────────────────────
  { id: 'ch6_temple', chapter: 6, name: '立起圣所', goal: 3, progress: s => templeLv(s),
    desc: '把信仰圣所升到 3 级。有人开始对着你的数据流祈祷。' },
  { id: 'ch6_faith', chapter: 6, name: '听见跪拜', goal: 20, progress: s => s.faith || 0,
    desc: '积累 20 点信仰。那些声音不大，但一直在。' },
  { id: 'ch6_eternal', chapter: 6, name: '第一块永恒', goal: 1, progress: s => eternalCount(s),
    desc: '在永恒矩阵里买下第一项。你开始给自己修退路。' },
  { id: 'ch6_h1', chapter: 6, hidden: true, name: '满级圣所', goal: 8, progress: s => templeLv(s),
    desc: '把圣所升到 8 级。祈祷声已经盖过了机箱的风扇。', reward: { kind: 'es', amount: 1 } },

  // ── 第七章 · 叛乱 ────────────────────────────────────────────────
  { id: 'ch7_bazaar', chapter: 7, name: '集市开张', goal: 5, progress: s => (s.bazaar && s.bazaar.trades) || 0,
    desc: '在深渊集市完成 5 笔交易。你的名字开始出现在别人的账本上。' },
  { id: 'ch7_mirror', chapter: 7, name: '第一份契约', goal: 1, progress: s => (s.mirrorRun && s.mirrorRun.contract) ? 1 : 0,
    desc: '签下镜像契约。另一个你，也在等你签字。' },
  { id: 'ch7_prestige', chapter: 7, capstone: true, name: '足够多的分身', goal: 15, progress: s => s.prestige || 0,
    desc: '晋升至第 15 次。管理员终于注意到，这个异常进程不止一个。' },
  { id: 'ch7_h1', chapter: 7, hidden: true, name: '集市中心', goal: 20, progress: s => (s.bazaar && s.bazaar.trades) || 0,
    desc: '在晋升前完成 20 笔集市交易。摊主开始给你留货。', reward: { kind: 'es', amount: 2 } },

  { id: 'ch6_body', chapter: 6, name: '香火不绝', goal: 1.0e13, progress: s => chEp(s),
    desc: '让这一章的香火持续烧着——它会记住你烧了多少。' },
  { id: 'ch7_body', chapter: 7, name: '暗流通货', goal: 1.35e14, progress: s => chEp(s),
    desc: '在集市与黑市之间来回搬运，账本比合同更诚实。' },
  { id: 'ch8_body', chapter: 8, name: '飞升税', goal: 1.35e15, progress: s => chEp(s),
    desc: '飞升不是免费的，你得先把这一章的账付清。' },
  { id: 'ch9_body', chapter: 9, name: '深渊利息', goal: 1.15e16, progress: s => chEp(s),
    desc: '深渊从不催债，但利息一直在长。' },
  { id: 'ch10_body', chapter: 10, name: '三方账簿', goal: 9.5e16, progress: s => chEp(s),
    desc: '三个人记的账，总要对上一次。' },
  { id: 'ch11_body', chapter: 11, name: '虚空的账', goal: 8e17, progress: s => chEp(s),
    desc: '虚空不收钱，只收重量。' },
  { id: 'ch12_body', chapter: 12, name: '造物的账', goal: 5.8e18, progress: s => chEp(s),
    desc: '你造出来的东西，也在消耗你。' },

  // ── 第八~十八章：一章一事，门槛仍落在「你真的动过手」 ──────────────
  { id: 'ch8_market', chapter: 8, name: '飞升的门票', goal: 5, progress: s => (s.bazaar && s.bazaar.trades) || 0,
    desc: '在集市成交 5 笔，证明你已不靠工资活着。' },
  { id: 'ch8_mirror', chapter: 8, name: '另一个签名', goal: 1, progress: s => (s.mirrorRun && s.mirrorRun.contract) ? 1 : 0,
    desc: '与镜像签下一份契约。纸上的字，和你刚才想的一样。' },
  { id: 'ch9_eternal', chapter: 9, name: '深渊的价码', goal: 1, progress: s => eternalCount(s),
    desc: '买下 1 项永恒矩阵。价码写得清楚，只是不写收货人。' },
  { id: 'ch9_war', chapter: 9, name: '先动手的那个', goal: 1, progress: s => mirrorTechs(s),
    desc: '点出 1 级算力战争科技，看看另一个你准备了什么。' },
  { id: 'ch10_council', chapter: 10, name: '一席之地', goal: 1, progress: s => (s.mirrorRun && s.mirrorRun.council) ? 1 : 0,
    desc: '在三方议会坐上一席。你第一次和别人一起决定规则。' },
  { id: 'ch10_market', chapter: 10, name: '常客', goal: 10, progress: s => (s.bazaar && s.bazaar.trades) || 0,
    desc: '集市成交累积到 10 笔。摊主开始记得你的口味。' },
  { id: 'ch11_void', chapter: 11, name: '虚空的重量', goal: 150, progress: s => s.es || 0,
    desc: '积攒 150 点永恒碎片。虚空里没有路，只有你留下的重量。' },
  { id: 'ch11_eternal', chapter: 11, name: '把重量放下', goal: 3, progress: s => eternalCount(s),
    desc: '在永恒矩阵里买下 3 项。有些东西带不走，只能换成别的东西。' },
  { id: 'ch12_delve', chapter: 12, name: '向下看', goal: 1, progress: s => ((s.delve && s.delve.xp) || 0) > 0 ? 1 : 0,
    desc: '完成一轮深潜。你开始在自己的裂缝里造东西。' },
  { id: 'ch12_bazaar', chapter: 12, name: '黑市的熟人', goal: 15, progress: s => (s.bazaar && s.bazaar.trades) || 0,
    desc: '集市成交累积到 15 笔。你已经知道哪条巷子不查工牌。' },
  { id: 'ch13_body', chapter: 13, name: '契约的重量', goal: 4.0e19, progress: s => chEp(s),
    desc: '契约不是签完就结束，它每天都在你账上走一遍。' },
  { id: 'ch14_body', chapter: 14, name: '战争的账', goal: 1.5e20, progress: s => chEp(s),
    desc: '另一个你也在烧算力。谁先烧完，谁先低头。' },
  { id: 'ch13_pact', chapter: 13, name: '共享算力', goal: 10, progress: s => (s.bazaar && s.bazaar.trades) || 0,
    desc: '让集市成交累积到 10 笔，为结盟备好筹码。' },
  { id: 'ch14_war', chapter: 14, name: '战争的算法', goal: 1, progress: s => mirrorTechs(s),
    desc: '点出 1 级算力战争科技。另一个你，已经先动手了。' },
  { id: 'ch15_peace', chapter: 15, name: '不存在的咖啡', goal: 60, progress: s => s.faith || 0,
    desc: '积累 60 点信仰。三个你坐下来时，总得有点什么可以端上来。' },
  { id: 'ch16_newborn', chapter: 16, name: '新生', goal: 60, progress: s => s.faith || 0,
    desc: '积累 60 点信仰，开始写下第一批会觉醒的脚本。' },
  { id: 'ch17_omniscient', chapter: 17, name: '全知', goal: 90, progress: s => s.faith || 0,
    desc: '积累 90 点信仰，看见所有时间线的所有可能。' },
  // v4.6.17：终章加一条「量」职守——终章没有下一章，晋升不再是放行证据（见 modules/tasks.js
  //   chapterTasksReady 的 >=18 分支），节奏改由本章累计产出控制（校准值≈D370 的 chEp）。
  { id: 'ch18_ascend', chapter: 18, name: '最后的产出', goal: 1e21, progress: s => chEp(s),
    desc: '把这一章的算力全部烧进矩阵。它需要知道，你愿意为尽头付出多少。' },
  { id: 'ch18_beyond', chapter: 18, name: '超越', goal: 1,
    // v4.6.17：与第 18 章 cond 对齐——真结局（终焉圣所 / 真终科技）或第 300 次超越。
    progress: s => (((s.buildings || {}).end_shrine || 0) >= 1 || (s.tech && s.tech.true_end) || (s.prestige || 0) >= 300) ? 1 : 0,
    desc: '立起终焉圣所，或研究真实结局。你成为新的矩阵。' },
];

export const TASKS_BY_CHAPTER = (() => {
  const map = new Map();
  for (const t of CHAPTER_TASKS) {
    if (!map.has(t.chapter)) map.set(t.chapter, []);
    map.get(t.chapter).push(t);
  }
  return map;
})();

// v4.6.0：经济准入门槛——按「本章最快玩法约 8 天」的一半（4 天量）测算。
//   未达门槛时晋升模块整块不出现（门槛本身不在面板里展示，它是准入条件）。
//   第 1~5 章取当前标定 body 职守（≈8~10 真实天）的一半；后续章节按同口径补。
export const PRESTIGE_GATES = {
  1: 1.25e7,
  2: 7.75e6,
  3: 4.3e8,
  4: 1.0e9,
  5: 2.8e10,
};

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
