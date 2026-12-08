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
      { name: '裂隙升级', desc: '在裂隙升级树里点两级。', goal: 2, progress: s => sumObj(s.riftUpgrades), anchor: '[data-rift-buy]' },
      { name: '遗物入手', desc: '用 DM 买下第一件深渊遗物。', goal: 1, progress: s => sumObj(s.relics), anchor: '[data-relic-buy]' },
    ],
    hidden: { name: '余烬余温', desc: '攒下 200 份余烬。没有人要求你留这么久。', goal: 200, progress: s => (s.riftEmber || 0), anchor: '[data-rift-buy]' },
  }],
  pets: [{
    guide: [
      { name: '孵化协议', desc: '用 PT 孵化第一只异兽。', goal: 1, progress: s => countObj(s.pets), anchor: '[data-pet-up]' },
      { name: '喂下第一口', desc: '给异兽投喂一次口粮。', goal: 1, progress: s => ((s._petActs && s._petActs.feed) || 0), anchor: '[data-food-bar]' },
      { name: '第一次融合', desc: '完成一次异兽融合。', goal: 1, progress: s => (s.fusesDone || 0), anchor: '[data-pet-xp]' },
    ],
    daily: [
      { name: '喂养三次', desc: '本章投喂异兽三次。', goal: 3, progress: delta('petFeed', s => ((s._petActs && s._petActs.feed) || 0)), anchor: '[data-food-bar]' },
      { name: '照料两次', desc: '本章照料异兽两次。', goal: 2, progress: delta('petCare', s => ((s._petActs && s._petActs.care) || 0)), anchor: '[data-pet-up]' },
    ],
    hidden: { name: '满仓的孵化器', desc: '在晋升前把口粮攒到 100。孵化器一直响着，你没关。', goal: 100, progress: s => (s.petFood || 0), anchor: '[data-pet-silo-food]' },
  }],
  religion: [
    {
      guide: [
        { name: '唤醒信仰', desc: '让工作台听见第一声祈祷。', goal: 1, progress: s => (s.religion && s.religion.unlocked ? 1 : 0), anchor: '[data-religion-unlock]' },
        { name: '立起圣所', desc: '建起第一座圣所。', goal: 1, progress: s => ((s.religion && s.religion.temple) || 0), anchor: '[data-religion-temple]' },
        { name: '第一页残页', desc: '让斋志显形第一页。', goal: 1, progress: s => faithPages(s), anchor: '[data-rel-paper]' },
      ],
      daily: [
        { name: '圣所再升一级', desc: '把圣所升到 2 级。', goal: 2, progress: s => ((s.religion && s.religion.temple) || 0), anchor: '[data-religion-temple]' },
        { name: '赞颂一次', desc: '把满仓的 FP 献给太阳。', goal: 1, progress: s => ((s.devotion || 0) > 0 ? 1 : 0), anchor: '[data-religion-praise]' },
      ],
      hidden: { name: '初胜', desc: '在组织的第一次对决里压过对手。', goal: 1, progress: s => (faithRivalWin(s) ? 1 : 0), anchor: '[data-split-org]' },
    },
    {
      guide: [
        { name: '圣所三级', desc: '把圣所升到 3 级，让祈祷有回声。', goal: 3, progress: s => ((s.religion && s.religion.temple) || 0), anchor: '[data-religion-temple]' },
        { name: '第一位朝圣者', desc: '让一名线程把名字写进组织。', goal: 1, progress: s => pilgrimCount(s), anchor: '[data-religion-tab]' },
        { name: '残页成纪', desc: '让三条战线都显形至少一页。', goal: 3, progress: s => faithPages(s), anchor: '[data-rel-paper]' },
      ],
      daily: [
        { name: '圣所五级', desc: '把圣所升到 5 级。', goal: 5, progress: s => ((s.religion && s.religion.temple) || 0), anchor: '[data-religion-temple]' },
        { name: '超验一层', desc: '完成一次超验。', goal: 1, progress: s => (s.transcend || 0), anchor: '[data-religion-transcend]' },
      ],
      hidden: { name: '封存的回响', desc: '把一整纪的故事封存、同步、再看一遍。', goal: 1, progress: s => (faithSyncedAny(s) ? 1 : 0), anchor: '[data-rel-paper]' },
    },
    {
      guide: [
        { name: '圣所八级', desc: '把圣所升到 8 级，祈祷声盖过风扇。', goal: 8, progress: s => ((s.religion && s.religion.temple) || 0), anchor: '[data-religion-temple]' },
        { name: '三座发源地', desc: '为信众营建三座发源地。', goal: 3, progress: s => faithOrigins(s), anchor: '[data-religion-sanctum]' },
        { name: '遗物布道', desc: '让组织在对外对决里赢下一次。', goal: 1, progress: s => (faithRivalWin(s) ? 1 : 0), anchor: '[data-split-org]' },
      ],
      daily: [
        { name: '圣所十级', desc: '把圣所升到 10 级。', goal: 10, progress: s => ((s.religion && s.religion.temple) || 0), anchor: '[data-religion-temple]' },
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
        { name: '跃迁一次', desc: '完成一次跃迁。', goal: 1, progress: delta('jumpUses', s => s.jumpUses || 0), anchor: '[data-warp]' },
      ],
      hidden: { name: '星尘初页', desc: '让星尘账本第一次出现数字。', goal: 1, progress: s => (sumObj(s.starRes) > 0 ? 1 : 0), anchor: '[data-star-up]' },
    },
    {
      guide: [
        { name: '本章远征三次', desc: '本章再派三支探测队。', goal: 3, progress: delta('expeditionsDone', s => s.expeditionsDone || 0), anchor: '[data-galaxy]' },
        { name: '首次征召', desc: '用星核征召一次。', goal: 1, progress: s => ((s.starCore || 0) > 0 ? 1 : 0), anchor: '[data-gacha-pull]' },
        { name: '第二颗星', desc: '完成两个星系的探索。', goal: 2, progress: s => sumObj(s.galaxyDone), anchor: '[data-galaxy]' },
      ],
      daily: [
        { name: '本章远征五次', desc: '本章派出五支探测队。', goal: 5, progress: delta('expeditionsDone', s => s.expeditionsDone || 0), anchor: '[data-galaxy]' },
        { name: '跃迁三次', desc: '完成三次跃迁。', goal: 3, progress: delta('jumpUses', s => s.jumpUses || 0), anchor: '[data-warp]' },
      ],
      hidden: { name: '五连征召', desc: '攒下三枚星核，让征召台亮起来。', goal: 3, progress: s => (s.starCore || 0), anchor: '[data-gacha-pull]' },
    },
    {
      guide: [
        { name: '星区控制', desc: '让战争线控制一个星区。', goal: 1, progress: s => sectorsHeld(s), anchor: '[data-sector-attack]' },
        { name: '击退反攻', desc: '击退一次帝国反攻。', goal: 1, progress: s => ((s.galactic && s.galactic.raidsRepelled) || 0), anchor: '[data-sector-attack]' },
        { name: '死星攻坚', desc: '参与一次死星攻坚。', goal: 1, progress: s => (s.galactic && s.galactic.deathStar && s.galactic.deathStar.assaulted ? 1 : 0), anchor: '[data-sector-attack]' },
      ],
      daily: [
        { name: '本章远征五次', desc: '本章派出五支探测队。', goal: 5, progress: delta('expeditionsDone', s => s.expeditionsDone || 0), anchor: '[data-galaxy]' },
        { name: '跃迁五次', desc: '完成五次跃迁。', goal: 5, progress: delta('jumpUses', s => s.jumpUses || 0), anchor: '[data-warp]' },
      ],
      hidden: { name: '帝国残响', desc: '击退三次帝国反攻。星图边缘会安静很久。', goal: 3, progress: s => ((s.galactic && s.galactic.raidsRepelled) || 0), anchor: '[data-sector-attack]' },
    },
    {
      guide: [
        { name: '第一个殖民地', desc: '在星系里写下自己的第一台服务器。', goal: 1, progress: s => colonies(s), anchor: '[data-galaxy]' },
        { name: '星系全图', desc: '完成六个星系的探索。', goal: 6, progress: s => sumObj(s.galaxyDone), anchor: '[data-galaxy]' },
        { name: '第二个殖民地', desc: '再建一个殖民地。', goal: 2, progress: s => colonies(s), anchor: '[data-galaxy]' },
      ],
      daily: [
        { name: '本章远征十次', desc: '本章派出十支探测队。', goal: 10, progress: delta('expeditionsDone', s => s.expeditionsDone || 0), anchor: '[data-galaxy]' },
        { name: '跃迁十次', desc: '完成十次跃迁。', goal: 10, progress: delta('jumpUses', s => s.jumpUses || 0), anchor: '[data-warp]' },
      ],
      hidden: { name: '六殖民地', desc: '把六个星系都变成你的服务器。', goal: 6, progress: s => colonies(s), anchor: '[data-galaxy]' },
    },
  ],
  mirror: [
    {
      guide: [
        { name: '签下契约', desc: '接受另一条时间线的第一次通讯。', goal: 1, progress: s => (s.mirrorRun && s.mirrorRun.contract ? 1 : 0), anchor: '[data-mirror-contract]' },
        { name: '战争科技一级', desc: '研究一级算力战争科技。', goal: 1, progress: s => sumObj(s.mirror && s.mirror.techs), anchor: '[data-mirror-war]' },
        { name: '第一笔战功', desc: '让镜像截取到第一笔战功。', goal: 1, progress: s => ((s.mirror && s.mirror.merit) || 0), anchor: '[data-mirror-war]' },
      ],
      daily: [
        { name: '战争科技两级', desc: '把战争科技点到 2 级。', goal: 2, progress: s => sumObj(s.mirror && s.mirror.techs), anchor: '[data-mirror-war]' },
        { name: '战功过千', desc: '攒下 1,000 战功。', goal: 1000, progress: s => ((s.mirror && s.mirror.merit) || 0), anchor: '[data-mirror-war]' },
      ],
      hidden: { name: '窥见输出', desc: '让镜像看见你的第一项输出。', goal: 1, progress: s => countObj(s.mirror && s.mirror.seen), anchor: '[data-mirror-contract]' },
    },
    {
      guide: [
        { name: '坐上一席', desc: '在三方议会里选一个席位。', goal: 1, progress: s => (s.mirrorRun && s.mirrorRun.council ? 1 : 0), anchor: '[data-mirror-council]' },
        { name: '战争科技三级', desc: '把战争科技点到 3 级。', goal: 3, progress: s => sumObj(s.mirror && s.mirror.techs), anchor: '[data-mirror-war]' },
        { name: '所有席位', desc: '把三席都坐过一遍。', goal: 1, progress: s => (s.mirror && s.mirror.allSeen ? 1 : 0), anchor: '[data-mirror-council]' },
      ],
      daily: [
        { name: '战功过万', desc: '攒下 10,000 战功。', goal: 10000, progress: s => ((s.mirror && s.mirror.merit) || 0), anchor: '[data-mirror-war]' },
        { name: '战争科技五级', desc: '把战争科技点到 5 级。', goal: 5, progress: s => sumObj(s.mirror && s.mirror.techs), anchor: '[data-mirror-war]' },
      ],
      hidden: { name: '全图鉴', desc: '让镜像看见你的全部输出。', goal: 1, progress: s => (s.mirror && s.mirror.allSeen ? 1 : 0), anchor: '[data-mirror-council]' },
    },
  ],
  delve: [{
    guide: [
      { name: '唤醒深渊之眼', desc: '在深潜面板里完成第一次下潜。', goal: 1, progress: s => (s.delve && s.delve.unlocked ? 1 : 0), anchor: '[data-delve-unlock]' },
      { name: '首次注入', desc: '把 VS 注入深潜。', goal: 1, progress: s => ((s.delve && s.delve.xp) || 0), anchor: '[data-delve-inject]' },
      { name: '深潜升级', desc: '买下第一项深潜升级。', goal: 1, progress: s => sumObj(s.delve && s.delve.up), anchor: '[data-delve-upg]' },
    ],
    daily: [
      { name: '深度十层', desc: '把本层深度推到 10。', goal: 10, progress: s => ((s.delve && s.delve.xp) || 0), anchor: '[data-delve-inject]' },
      { name: '深潜升级两次', desc: '再买一项深潜升级。', goal: 2, progress: s => sumObj(s.delve && s.delve.up), anchor: '[data-delve-upg]' },
    ],
    hidden: { name: '虚空之心', desc: '在深潜里走到 20 层。外面什么都没有，只有你自己的回声。', goal: 20, progress: s => ((s.delve && s.delve.xp) || 0), anchor: '[data-delve-inject]' },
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
  out.push({
    id: `ch${chapter}_body`, chapter, kind: 'base', name: rhythm.name + '的底账', desc: '本章累计产出 EP',
    goal: rhythm.epTarget, progress: chEp, requires: [],
    reward: { res: 'ep', amount: Math.max(1, Math.round(rhythm.epTarget * 0.001)) },
    guide: { tab: 'shop', anchor: '#shop-panel' },
  });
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
  { id: 'ch13_body', chapter: 13, name: '契约的重量', goal: 4.0e19, progress: chEp, desc: '累计产出 EP' },
  { id: 'ch14_body', chapter: 14, name: '战争的账', goal: 1.5e20, progress: chEp, desc: '累计产出 EP' },
  { id: 'ch14_war', chapter: 14, name: '战争的算法', goal: 1, progress: s => sumObj(s.mirror && s.mirror.techs), desc: '研究算力战争' },
  { id: 'ch15_peace', chapter: 15, name: '不存在的咖啡', goal: 60, progress: s => s.faith || 0, desc: '积累信仰' },
  { id: 'ch16_newborn', chapter: 16, name: '新生', goal: 60, progress: s => s.faith || 0, desc: '积累信仰' },
  { id: 'ch17_omniscient', chapter: 17, name: '全知', goal: 90, progress: s => s.faith || 0, desc: '积累信仰' },
  { id: 'ch17_sync_h', chapter: 17, hidden: true, name: '封存的回响', goal: 1, progress: s => (faithSyncedAny(s) ? 1 : 0), desc: '把一整纪的故事封存、同步、再看一遍。', reward: { kind: 'pp', amount: 4 } },
  { id: 'ch18_ascend', chapter: 18, name: '最后的产出', goal: 1e21, progress: chEp, desc: '累计产出 EP' },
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
