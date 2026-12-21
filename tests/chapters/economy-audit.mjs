// CH 类经济审计（v5.2.1，深渊大改后专项）。
//
// 用户口径：「主要检查各个 EP 能直接转换的子资源的量，能否保证 EP 不过剩 / 子玩法」。
// 本脚本不替代章节推进校准（run-range / run-parallel），只做三件事：
//   ① 列清「EP 直接可兑换的子资源」通道及其容量真源（RESOURCE_REGISTRY + economy cap 函数）；
//   ② 读 CH 采样报告，逐章量出 EP 贴顶时长、购买力、子资源余额，判 EP 过剩 / 通道饱和；
//   ③ 源码级红线：赛车链不产不耗 EP、DM 入口仍是 EP→DM、内存是子货币不上顶栏。
//
// 用法：node tests/chapters/economy-audit.mjs
// 产物：tests/chapters/reports/economy-audit.json（该目录已在 .gitignore，不持久化）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const REPORTS = path.join(ROOT, 'tests/chapters/reports');
const imp = p => import(pathToFileURL(path.join(ROOT, p)).href);

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, clear() {} };
globalThis.window = { addEventListener() {} };
globalThis.document = {
  getElementById: () => null,
  createElement: () => ({ style: {}, classList: { add() {}, remove() {}, toggle() {} }, addEventListener() {} }),
  body: { classList: { add() {}, remove() {} } },
  addEventListener() {},
};

const { RESOURCE_REGISTRY, topBarResourceIds } = await imp('src/data/resources.js');
const { S, defaultState } = await imp('src/state.js');
const ECON = await imp('src/modules/economy.js');
const { SEC_PER_DAY } = await imp('src/core/time.js');
const { faithCap } = await imp('src/data/religions.js');
const { RACE, RACE_TIERS } = await imp('src/data/racing.js');

const readSrc = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
const strip = s => s.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map(l => l.replace(/\/\/.*$/, '')).join('\n');
const num = n => Number.isFinite(Number(n)) ? Number(n) : 0;
const r2 = n => Math.round(num(n) * 100) / 100;

// ---------- ① 通道清单（单一真源） ----------
const CAPS = {
  rp: st => ECON.rpCap(st),
  dm: st => ECON.dmCap(st),
  pt: st => ECON.ptCap(st),
  faith: st => faithCap(st),
};
const CHANNEL_LABEL = {
  rp: '灵感工坊（EP→RP）', dm: '探采平台（EP→DM）', pt: '孵化工坊（EP→PT）',
  faith: '宗教（EP→FP）', starCps: '星际燃料', merit: '镜像战功', vs: '深潜虚空碎片',
};

const base = defaultState();
const epCap = ECON.epStorageCap(base);
const channels = topBarResourceIds().filter(id => id !== 'ep').map(id => {
  const def = RESOURCE_REGISTRY[id];
  const cap = CAPS[id] ? r2(CAPS[id](base)) : null;
  return {
    id, name: def ? def.name : id,
    layer: def ? def.layer : null,
    epChannel: CHANNEL_LABEL[id] || null,
    cap, capPerEpCap: cap != null && epCap > 0 ? r2(cap / epCap) : null,
    hasCap: cap != null,
  };
});

// 各通道的额度不再用「开局态」推算：开局未解锁灵感工坊 / 探采平台，rp/dm 恒为 0，
//   会误读成「通道无法吸收 EP」。改由 ② 的逐日采样差分算真实的 EP 供给与吸收（见 epFlow）。

// ---------- ② 逐章实测 ----------
function reportOf(n) {
  const f = path.join(REPORTS, `ch${n}-report.json`);
  if (!fs.existsSync(f)) return null;
  try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; }
}

function chapterMetrics(n) {
  const r = reportOf(n);
  if (!r || !Array.isArray(r.daily) || !r.daily.length) return { chapter: n, missing: true };
  const d = r.daily;
  const ratios = d.map(x => num(x.cap) > 0 ? num(x.ep) / num(x.cap) : 0);
  const tailFrom = Math.floor(d.length * 0.75);
  const tail = ratios.slice(tailFrom);
  const stallDays = ratios.filter(v => v >= 0.98).length;
  const end = d[d.length - 1] || {};
  const snap = (r.actual && r.actual.endSnapshot) || {};
  const epRatioTail = tail.length ? tail.reduce((a, b) => a + b, 0) / tail.length : 0;
  const capStallRatio = d.length ? stallDays / d.length : 0;
  const buys = num((r.stats || {}).buys) || d.reduce((a, x) => a + num(x.buys), 0);
  // EP 过剩：末段长期贴顶且没有「买不动」报错（说明不是卡门槛，而是真的无处可花）
  const surplus = epRatioTail > 0.9 && capStallRatio > 0.4 && num((r.stats || {}).buyFails) === 0;
  return {
    chapter: n,
    days: d.length,
    verdict: r.verdict,
    peakCps: r2(Math.max(...d.map(x => num(x.cps)))),
    epCapPeak: r2(Math.max(...ratios)),
    epCapTail: r2(epRatioTail),
    capStallDays: stallDays,
    capStallRatio: r2(capStallRatio),
    runEarned: r2(end.runEarned),
    rpEnd: r2(end.rp),
    buys: r2(buys),
    buyFails: num((r.stats || {}).buyFails),
    epSurplus: surplus,
    abyss: {
      dmSeen: !!(snap.resDiscovered && snap.resDiscovered.dm),
      ember: r2(snap.riftEmber),
      relics: Object.keys(snap.relics || {}).length,
      vs: r2(snap.vs),
      faith: r2(snap.faith),
    },
    pageErrors: (r.pageErrors || []).length,
  };
}

const chapters = Array.from({ length: 18 }, (_, i) => chapterMetrics(i + 1));
const measured = chapters.filter(c => !c.missing);
const surplusChapters = measured.filter(c => c.epSurplus).map(c => c.chapter);

/**
 * 每游戏天 EP 供给 / 吸收（实测口径）。
 * daily[i].runEarned 是「本局累计 EP 产出」，ep 是余额：
 *   ΔrunEarned = 当日 EP 流入；ΔrunEarned - Δep = 当日被各通道花掉的 EP。
 * 晋升会让累计量归零，ΔrunEarned <= 0 的天直接跳过，不参与均值。
 */
function epFlowOf(n) {
  const r = reportOf(n);
  if (!r || !Array.isArray(r.daily) || r.daily.length < 2) return null;
  const d = r.daily;
  let inflow = 0, outflow = 0, counted = 0;
  for (let i = 1; i < d.length; i++) {
    const dRun = num(d[i].runEarned) - num(d[i - 1].runEarned);
    const dEp = num(d[i].ep) - num(d[i - 1].ep);
    if (dRun <= 0) continue;
    inflow += dRun;
    outflow += Math.max(0, dRun - dEp);
    counted++;
  }
  if (!counted) return null;
  return {
    chapter: n,
    epInPerGameDay: r2(inflow / counted),
    epOutPerGameDay: r2(outflow / counted),
    absorbRatio: inflow > 0 ? r2(outflow / inflow) : 0,
  };
}
const epFlow = Array.from({ length: 18 }, (_, i) => epFlowOf(i + 1)).filter(Boolean);
const flowMean = key => epFlow.length ? r2(epFlow.reduce((a, x) => a + x[key], 0) / epFlow.length) : null;

// ---------- ③ 源码级红线 ----------
const racingData = strip(readSrc('src/data/racing.js'));
const racingRun = strip(readSrc('src/modules/racing.js'));
const economySrc = strip(readSrc('src/modules/economy.js'));
const resourcesSrc = strip(readSrc('src/data/resources.js'));
const redlines = [
  {
    name: '赛车链不新增 EP 出口（不写 S.ep / 不调 addEp）',
    ok: !/\bS\.ep\b|\baddEp\(|\bst\.ep\s*[-+*/]?=/.test(racingRun + racingData),
  },
  {
    name: 'DM 仍只由探采平台 EP→DM 产生，且单价无科技折扣',
    ok: /export function vehicleEpPerDm/.test(economySrc) && !/rigEpDiscount|econLv/.test(economySrc),
  },
  {
    name: '内存注册为子货币、不上顶栏、无上限',
    ok: /mem:\s*r\('sub'/.test(resourcesSrc) && !/mem:\s*r\([^)]*bar:\s*true/.test(resourcesSrc),
  },
  {
    name: '赛车链余烬按「前期约 1.2 / 游戏年」标定（裂隙只产 DM，余烬唯一来源为赛车胜出）',
    ok: RACE_TIERS[0].emberPerWin === 0.1 && RACE.windowWins === 12 && RACE.windowSize === 20,
  },
];

const summary = {
  epCapAtStart: r2(epCap),
  epPerGameDayAtStart: r2(ECON.computeCps(base) * SEC_PER_DAY),
  channels,
  epFlow,
  meanEpInPerGameDay: flowMean('epInPerGameDay'),
  meanEpOutPerGameDay: flowMean('epOutPerGameDay'),
  meanAbsorbRatio: flowMean('absorbRatio'),
  minAbsorbRatio: epFlow.length ? r2(Math.min(...epFlow.map(x => x.absorbRatio))) : null,
  chapters,
  measuredCount: measured.length,
  surplusChapters,
  meanEpCapTail: measured.length ? r2(measured.reduce((a, c) => a + c.epCapTail, 0) / measured.length) : null,
  maxEpCapPeak: measured.length ? r2(Math.max(...measured.map(c => c.epCapPeak))) : null,
  abyssChained: measured.filter(c => c.abyss.dmSeen).length,
  abyssWithEmber: measured.filter(c => c.abyss.ember > 0).length,
  redlines,
  redlinesPass: redlines.every(x => x.ok),
  pageErrorTotal: measured.reduce((a, c) => a + c.pageErrors, 0),
};

if (!fs.existsSync(REPORTS)) fs.mkdirSync(REPORTS, { recursive: true });
fs.writeFileSync(path.join(REPORTS, 'economy-audit.json'), JSON.stringify(summary, null, 2));

// ---------- 控制台摘要 ----------
const line = (a, b, c, d, e, f, g) => console.log(
  String(a).padEnd(5), String(b).padEnd(7), String(c).padEnd(8), String(d).padEnd(9),
  String(e).padEnd(8), String(f).padEnd(8), g === undefined ? '' : String(g).padEnd(8));
console.log('=== CH 经济审计：EP 与直转化子资源 ===');
console.log(`开局 EP 上限 ${summary.epCapAtStart} / 每游戏天产出 ${summary.epPerGameDayAtStart}`);
console.log('通道（EP 可兑换，顶栏显示）：');
for (const c of channels) {
  console.log(`  ${c.id.padEnd(9)} ${String(c.name).padEnd(8)} 上限=${String(c.cap).padEnd(12)} /EP上限=${String(c.capPerEpCap).padEnd(8)} ${c.epChannel || '（玩法产出）'}`);
}
const flowMap = new Map(epFlow.map(x => [x.chapter, x]));
console.log(`每游戏天 EP 供给/吸收（${epFlow.length} 章实测）：流入 ${summary.meanEpInPerGameDay} · 花出 ${summary.meanEpOutPerGameDay} · 吸收率均值 ${summary.meanAbsorbRatio}（最低 ${summary.minAbsorbRatio}）`);
console.log('\n章  days  ep/cap峰  ep/cap尾  贴顶天  EP过剩  EP吸收  DM已见/余烬/遗物');
line('ch', 'days', 'peak', 'tail', 'stall', 'surplus', 'absorb');
for (const c of chapters) {
  if (c.missing) { console.log(`ch${c.chapter} 报告缺失`); continue; }
  console.log(String(c.chapter).padEnd(5), String(c.days).padEnd(7), String(c.epCapPeak).padEnd(8),
    String(c.epCapTail).padEnd(9), String(c.capStallDays).padEnd(8),
    String(c.epSurplus).padEnd(8),
    String(flowMap.get(c.chapter)?.absorbRatio ?? '-').padEnd(8),
    `${c.abyss.dmSeen}/${c.abyss.ember}/${c.abyss.relics}`);
}
console.log(`\n实测章 ${measured.length}/18；EP 过剩章：${surplusChapters.length ? surplusChapters.join(',') : '无'}`);
console.log(`末段 ep/cap 均值 ${summary.meanEpCapTail}；峰值最大 ${summary.maxEpCapPeak}`);
console.log(`注：v5.2.2 起裂隙只产 DM，余烬唯一来源为赛车胜出（前期约 1.2 / 游戏年）；60 天窗口内尚未开赛属预期。`);
console.log(`深渊链：DM 已见 ${summary.abyssChained} 章，产出余烬 ${summary.abyssWithEmber} 章；页面异常 ${summary.pageErrorTotal}`);
for (const r of redlines) console.log(`  ${r.ok ? '✓' : '✗'} ${r.name}`);
console.log(`\n红线总判定：${summary.redlinesPass ? 'PASS' : 'FAIL'}（报告 tests/chapters/reports/economy-audit.json，gitignore 不持久化）`);
