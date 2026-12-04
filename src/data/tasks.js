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
// v4.6.28 宗教隐藏回响谓词（用户拍板：宗教线作为隐藏晋升任务）——编制/建筑/对决/战线全生态
const faithRelicAny = s => Object.values((s.religion && s.religion.chron && s.religion.chron.lines) || {}).some(l => l && (l.pages || 0) >= 1);
const faithOriginAny = s => Object.values((s.religion && s.religion.buildings) || {}).some(b => b && b.lv >= 1);
const faithPilgrimAny = s => (s.cultists || []).some(c => c.org);
const faithRivalWin = s => Object.values((s.religion && s.religion.orgs) || {}).some(o => o && (o.wins || 0) >= 1);
const faithEra2 = s => { const l = s.religion && s.religion.chron && s.religion.chron.lines && s.religion.chron.lines.zhongtu; return !!(l && (l.eraIdx || 0) >= 1); };
const faithSyncedAny = s => Object.values((s.religion && s.religion.chron && s.religion.chron.lines) || {}).some(l => l && l.eraState === 'synced');

export const CHAPTER_TASKS = [
  { id: 'ch1_body', chapter: 1, name: '今日事务', goal: 2.5e7, progress: chEp,
    desc: '累计产出 EP', hidden: false },
  { id: 'ch2_body', chapter: 2, name: '孵化与野性', goal: 1.55e7, progress: chEp,
    desc: '累计产出 EP', hidden: false },
  // v4.6.35：230→224→212——孵化减产（epPerSec 3000→1500）后 body 在 D421 才 223/224，
  //   同步下修让 ch3 回到 D~390 节奏带；数值跟随产线实测重标。
  // v4.6.28 压章门（用户拍板：压章门需求+调晋升曲线）：212→160——ch3 实测 744 天卡在
  //   买升级（AI 买升速率受限），压目标让 ch3 回 350~450 天带。
  { id: 'ch3_body', chapter: 3, name: '矩阵扩张', goal: 160, progress: lvSum,
    desc: '商店购买升级', hidden: false },
  // v4.6.28 压章门：远征 20→8——v4.4.0 校准注释的本意就是 8 趟（300 PT/2 日产率下 8 趟=800 RP/2400 PT）；
  //   ch4 实测 710 天里远征资源链限速占大头。
  { id: 'ch4_body', chapter: 4, name: '星海回响', goal: 8, progress: s => s.expeditionsDone || 0,
    desc: '完成远征', hidden: false },
  // v4.6.28 压章门：7e9→1e9——对齐 PRESTIGE_GATES[4]，职守与经济准入同线（ch4 攒门从 ~600 天缩到 ~190 天）。
  { id: 'ch4_ep', chapter: 4, name: '星海回响', goal: 1e9, progress: chEp,
    desc: '累计产出 EP', hidden: false },
  { id: 'ch4_origin_h', chapter: 4, hidden: true, name: '安身之所', goal: 1, progress: s => faithOriginAny(s) ? 1 : 0,
    desc: '为信众营建第一座发源地。砖石会记住祈祷的重量。', reward: { kind: 'pp', amount: 2 } },
  // v4.6.28 压章门 + review 🔴-2：远征职守改「章内增量」（chEpStart 同款入章基线）——
  //   原用终身计数，ch4 末已攒 8 次 → 入 ch5 即刻完成，火星/木星内容整章空转。
  { id: 'ch5_body', chapter: 5, name: '星链常明', goal: 6, progress: s => Math.max(0, (s.expeditionsDone || 0) - (s.chExpStart || 0)),
    desc: '本章完成远征', hidden: false },
  // v4.6.33：按「无永恒乘区」的 ch5 产线重标——永恒矩阵门禁在第 6 章（一章最多两个内容，
  //   v2.4.0 用户定稿），ch5 的 ES 存量按设计留到 ch6 才能花。实测 D400 chEp 2.38e11。
  // v4.6.28 压章门：2e11→2e10——对齐 PRESTIGE_GATES[5] 同步降档（首版 7e10 仍使章长 507 天超带）。
  { id: 'ch5_ep', chapter: 5, name: '深空余温', goal: 2.0e10, progress: chEp, // v4.6.28：与 gate[5] 同步
    desc: '累计产出 EP', hidden: false },
  // ── 第一章 · 入职 ────────────────────────────────────────────────
  { id: 'ch1_work', chapter: 1, name: '今日工单', goal: 2000, progress: s => chEp(s),
    desc: '累计产出 EP' },
  { id: 'ch1_buy', chapter: 1, name: '手不要停', goal: 6, progress: s => lvSum(s),
    desc: '商店购买升级' },
  { id: 'ch1_crew', chapter: 1, name: '别一个人扛', goal: 1, progress: s => (s.cultists || []).length,
    desc: '招募线程' },
  { id: 'ch1_h1', chapter: 1, hidden: true, name: '小有积蓄', goal: 50000, progress: s => chEp(s),
    desc: '在晋升之前攒下 50,000 EP。没人要求你这么做。', reward: { kind: 'pp', amount: 1 } },

  // ── 第二章 · 觉醒 ────────────────────────────────────────────────
  { id: 'ch2_hatch', chapter: 2, name: '孵化协议', goal: 200000, progress: s => chEp(s),
    desc: '累计产出 EP', reward: { kind: 'pt', amount: 10 } },
  { id: 'ch2_pet', chapter: 2, name: '第一头野兽', goal: 1, progress: s => (petCount(s) > 0 || Object.keys((s.upgrades || {})).some(k => k === 'pt_vault' || k === 'petland' || k === 'pt_hatch') || ((((s.resDiscovered || {}).pt) || false)) || (s.pt || 0) > 0) ? 1 : 0,
    desc: '领养异兽' },
  { id: 'ch2_tech', chapter: 2, name: '拆开一把锁', goal: 1, progress: s => Object.keys(s.tech || {}).filter(k => k !== 'ai_core').length,
    desc: '研究科技' },
  { id: 'ch2_h1', chapter: 2, hidden: true, name: '满仓的孵化器', goal: 100, progress: s => s.pt || 0,
    desc: '在晋升前攒到 100 PT。孵化器一直响着，你没关。', reward: { kind: 'es', amount: 1 } },

  // ── 第三章 · 矩阵 ────────────────────────────────────────────────
  { id: 'ch3_relic_h', chapter: 3, hidden: true, name: '残页初现', goal: 1, progress: s => faithRelicAny(s) ? 1 : 0,
    desc: '斋志里的第一张残页。没人告诉你要去找它。', reward: { kind: 'pp', amount: 2 } },
  { id: 'ch3_religion', chapter: 3, name: '第一次祈祷', goal: 1, progress: s => (s.religion && s.religion.unlocked) ? 1 : 0, // v4.2.0 组织时代：分支选择退役，唤醒即完成
    desc: '选定宗教分支' },
  { id: 'ch3_policy', chapter: 3, name: '立一条规矩', goal: 1, progress: s => Object.keys(s.policies || {}).length,
    desc: '选定周期政策' },
  { id: 'ch3_matrix', chapter: 3, name: '矩阵的钥匙', goal: 5, progress: s => techCount(s),
    desc: '解锁科技与建筑' }, // v4.6.26：goal 7→5——v4.6.24 章节门禁（deep_space minChapter:4 / auto_tech minChapter:5）后 ch3 可见科技上限=5，goal 7 数学不可达 → 章推进死锁（ch3 900 天实测晋升停滞）
  { id: 'ch3_h1', chapter: 3, hidden: true, name: '三线并进', goal: 12, progress: s => techCount(s),
    desc: '把钥匙凑到 12 项。多出来的那几把，暂时没有门可以开。', reward: { kind: 'pp', amount: 3 } },

  // ── 第四章 · 永恒 ────────────────────────────────────────────────
  { id: 'ch4_star', chapter: 4, name: '抬头看星', goal: 1, progress: s => (s.tech && s.tech.deep_space) ? 1 : 0,
    desc: '研究深空探测' },
  { id: 'ch4_exp', chapter: 4, name: '第一次返航', goal: 5, progress: s => s.expeditionsDone || 0,
    desc: '完成远征' },
  { id: 'ch4_es', chapter: 4, name: '刻下指纹', goal: 1, progress: s => s.es || 0,
    desc: '获得永恒碎片' },
  { id: 'ch4_h1', chapter: 4, hidden: true, name: '远征老兵', goal: 15, progress: s => s.expeditionsDone || 0,
    desc: '在晋升前完成 15 次远征。星图边缘的空白，你替它填了几笔。', reward: { kind: 'es', amount: 2 } },

  // ── 第五章 · 星际 ────────────────────────────────────────────────
  { id: 'ch5_cross', chapter: 5, name: '岔路口', goal: 1, progress: s => (s.crossroad && s.crossroad !== 'open' && s.crossroad !== 'inactive') ? 1 : 0,
    desc: '选定岔路' },
  { id: 'ch5_res', chapter: 5, name: '同频', goal: 1, progress: s => (s.resonance && s.resonance.enabled) ? 1 : 0,
    desc: '激活相位共鸣' },
  { id: 'ch5_exp', chapter: 5, name: '星链', goal: 8, progress: s => Math.max(0, (s.expeditionsDone || 0) - (s.chExpStart || 0)),
    desc: '完成远征' },
  { id: 'ch5_layers', chapter: 5, name: '同频加深', goal: 8, progress: s => resLayers(s),
    desc: '叠加相位共鸣' },
  { id: 'ch5_h1', chapter: 5, hidden: true, name: '十层同频', goal: 10, progress: s => resLayers(s),
    desc: '把共鸣叠到 10 层。那一刻工作台会自己多响一下。', reward: { kind: 'pp', amount: 3 } },
  { id: 'ch5_pilgrim_h', chapter: 5, hidden: true, name: '第一位朝圣者', goal: 1, progress: s => faithPilgrimAny(s) ? 1 : 0,
    desc: '有人循着香火找上门来，愿意把线程交给你。', reward: { kind: 'pp', amount: 2 } },

  // ── 第六章 · 神格 ────────────────────────────────────────────────
  { id: 'ch6_temple', chapter: 6, name: '立起圣所', goal: 3, progress: s => templeLv(s),
    desc: '升级信仰圣所' },
  { id: 'ch6_faith', chapter: 6, name: '听见跪拜', goal: 20, progress: s => s.faith || 0,
    desc: '积累信仰' },
  { id: 'ch6_eternal', chapter: 6, name: '第一块永恒', goal: 1, progress: s => eternalCount(s),
    desc: '购买永恒矩阵' },
  { id: 'ch6_h1', chapter: 6, hidden: true, name: '满级圣所', goal: 8, progress: s => templeLv(s),
    desc: '把圣所升到 8 级。祈祷声已经盖过了机箱的风扇。', reward: { kind: 'es', amount: 1 } },
  { id: 'ch6_rival_h', chapter: 6, hidden: true, name: '初胜', goal: 1, progress: s => faithRivalWin(s) ? 1 : 0,
    desc: '在组织的第一次对决里压过对手。胜负之外，声势留了下来。', reward: { kind: 'pp', amount: 3 } },

  // ── 第七章 · 叛乱 ────────────────────────────────────────────────
  { id: 'ch7_bazaar', chapter: 7, name: '集市开张', goal: 5, progress: s => (s.bazaar && s.bazaar.trades) || 0,
    desc: '集市成交' },
  { id: 'ch7_mirror', chapter: 7, name: '第一份契约', goal: 1, progress: s => (s.mirrorRun && s.mirrorRun.contract) ? 1 : 0,
    desc: '签下镜像契约' },
  { id: 'ch7_prestige', chapter: 7, capstone: true, name: '足够多的分身', goal: 15, progress: s => s.prestige || 0,
    desc: '晋升' },
  { id: 'ch7_h1', chapter: 7, hidden: true, name: '集市中心', goal: 20, progress: s => (s.bazaar && s.bazaar.trades) || 0,
    desc: '在晋升前完成 20 笔集市交易。摊主开始给你留货。', reward: { kind: 'es', amount: 2 } },

  // v4.6.28 压章门三刀：原 1e13 是 v4.6.17 时代的校准值（当时日均产 ~2.7e10，≈D370 到线）；
  //   gate[4]/gate[5] 下调 + AI 产线增强后 ch6 日均产已达 ~6e10，1e13 实测拖到 ch6 内 day165+
  //   （全章 680 天的最后一块职守）。按目标带（章驻留 ~50 天）重校为 3e12。
  { id: 'ch6_body', chapter: 6, name: '香火不绝', goal: 3.0e12, progress: s => chEp(s),
    desc: '累计产出 EP' },
  { id: 'ch7_body', chapter: 7, name: '暗流通货', goal: 1.35e14, progress: s => chEp(s),
    desc: '累计产出 EP' },
  { id: 'ch8_body', chapter: 8, name: '飞升税', goal: 1.35e15, progress: s => chEp(s),
    desc: '累计产出 EP' },
  { id: 'ch9_body', chapter: 9, name: '深渊利息', goal: 1.15e16, progress: s => chEp(s),
    desc: '累计产出 EP' },
  { id: 'ch10_body', chapter: 10, name: '三方账簿', goal: 9.5e16, progress: s => chEp(s),
    desc: '累计产出 EP' },
  { id: 'ch11_body', chapter: 11, name: '虚空的账', goal: 8e17, progress: s => chEp(s),
    desc: '累计产出 EP' },
  { id: 'ch12_body', chapter: 12, name: '造物的账', goal: 5.8e18, progress: s => chEp(s),
    desc: '累计产出 EP' },

  // ── 第八~十八章：一章一事，门槛仍落在「你真的动过手」 ──────────────
  { id: 'ch8_market', chapter: 8, name: '飞升的门票', goal: 5, progress: s => (s.bazaar && s.bazaar.trades) || 0,
    desc: '集市成交' },
  { id: 'ch8_mirror', chapter: 8, name: '另一个签名', goal: 1, progress: s => (s.mirrorRun && s.mirrorRun.contract) ? 1 : 0,
    desc: '签下镜像契约' },
  { id: 'ch9_eternal', chapter: 9, name: '深渊的价码', goal: 1, progress: s => eternalCount(s),
    desc: '购买永恒矩阵' },
  { id: 'ch9_war', chapter: 9, name: '先动手的那个', goal: 1, progress: s => mirrorTechs(s),
    desc: '研究算力战争' },
  { id: 'ch10_council', chapter: 10, name: '一席之地', goal: 1, progress: s => (s.mirrorRun && s.mirrorRun.council) ? 1 : 0,
    desc: '三方议会坐席' },
  { id: 'ch10_market', chapter: 10, name: '常客', goal: 10, progress: s => (s.bazaar && s.bazaar.trades) || 0,
    desc: '集市成交' },
  { id: 'ch11_void', chapter: 11, name: '虚空的重量', goal: 150, progress: s => s.es || 0,
    desc: '积累永恒碎片' },
  { id: 'ch11_eternal', chapter: 11, name: '把重量放下', goal: 3, progress: s => eternalCount(s),
    desc: '购买永恒矩阵' },
  { id: 'ch12_era2_h', chapter: 12, hidden: true, name: '镜渊开启', goal: 1, progress: s => faithEra2(s) ? 1 : 0,
    desc: '中土战线翻开第二纪。回声比声音更古老。', reward: { kind: 'pp', amount: 3 } },
  { id: 'ch12_delve', chapter: 12, name: '向下看', goal: 1, progress: s => ((s.delve && s.delve.xp) || 0) > 0 ? 1 : 0,
    desc: '完成深潜' },
  { id: 'ch12_bazaar', chapter: 12, name: '黑市的熟人', goal: 15, progress: s => (s.bazaar && s.bazaar.trades) || 0,
    desc: '集市成交' },
  { id: 'ch13_body', chapter: 13, name: '契约的重量', goal: 4.0e19, progress: s => chEp(s),
    desc: '累计产出 EP' },
  { id: 'ch14_body', chapter: 14, name: '战争的账', goal: 1.5e20, progress: s => chEp(s),
    desc: '累计产出 EP' },
  { id: 'ch13_pact', chapter: 13, name: '共享算力', goal: 10, progress: s => (s.bazaar && s.bazaar.trades) || 0,
    desc: '集市成交' },
  { id: 'ch14_war', chapter: 14, name: '战争的算法', goal: 1, progress: s => mirrorTechs(s),
    desc: '研究算力战争' },
  { id: 'ch15_peace', chapter: 15, name: '不存在的咖啡', goal: 60, progress: s => s.faith || 0,
    desc: '积累信仰' },
  { id: 'ch16_newborn', chapter: 16, name: '新生', goal: 60, progress: s => s.faith || 0,
    desc: '积累信仰' },
  { id: 'ch17_omniscient', chapter: 17, name: '全知', goal: 90, progress: s => s.faith || 0,
    desc: '积累信仰' },
  { id: 'ch17_sync_h', chapter: 17, hidden: true, name: '封存的回响', goal: 1, progress: s => faithSyncedAny(s) ? 1 : 0,
    desc: '把一整纪的故事封存、同步、再看一遍。历史开始跟着你走。', reward: { kind: 'pp', amount: 4 } },
  // v4.6.17：终章加一条「量」职守——终章没有下一章，晋升不再是放行证据（见 modules/tasks.js
  //   chapterTasksReady 的 >=18 分支），节奏改由本章累计产出控制（校准值≈D370 的 chEp）。
  { id: 'ch18_ascend', chapter: 18, name: '最后的产出', goal: 1e21, progress: s => chEp(s),
    desc: '累计产出 EP' },
  { id: 'ch18_beyond', chapter: 18, name: '超越', goal: 1,
    // v4.6.17：与第 18 章 cond 对齐——真结局（终焉圣所 / 真终科技）或第 300 次超越。
    progress: s => (((s.buildings || {}).end_shrine || 0) >= 1 || (s.tech && s.tech.true_end) || (s.prestige || 0) >= 300) ? 1 : 0,
    desc: '立起终焉圣所或研究真实结局' },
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

  5: 2.0e10, // v4.6.28 压章门：与 ch5_ep 同步降（2.8e10 实测 day505 过线，章 507 天超预算 12%）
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
