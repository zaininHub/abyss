// v5.4.1（用户 12-16 第 10 轮反馈）：
//   ① 顶栏资源固定位置；② 赞颂取消 80% 门槛并说明超验怎么升；③ 删除宗教总览长文案；
//   ④ 编年史升级项补故事文案；⑤ 赛车每辆状态都不重复（含休息/维护/候场与级别）；
//   ⑥ 最左列加宽、AI 两列对齐；⑦ 档案去内嵌遮罩壳。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, clear() {} };
globalThis.window = { addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }) };
globalThis.document = {
  getElementById: () => null,
  createElement: () => ({ style: {}, classList: { add() {}, remove() {}, toggle() {} }, addEventListener() {} }),
  body: { classList: { add() {}, remove() {} } },
  addEventListener() {},
  querySelectorAll: () => [],
};

const root = new URL('../', import.meta.url);
const read = p => readFileSync(new URL(p, root), 'utf8');
const css = read('src/style.css');
const rel = read('src/modules/religions.js');
const race = read('src/modules/racing.js');
const racePanel = read('src/modules/racingPanel.js');

const { S, defaultState } = await import('../src/state.js');
const REL = await import('../src/modules/religions.js');
const RACE = await import('../src/modules/racing.js');
const { FAITH_LINES } = await import('../src/data/faithCampaigns.js');

function fresh() {
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, defaultState());
  S.chapter = '12';
  S.religion = { unlocked: true, branch: 'sun', seal: 1, temple: 1, devotion: 0, transcend: 0 };
  S.gameMs = 1;
  S.faith = 0;
  S.devotion = 0;
  S.transcend = 0;
  return S;
}

test('v541-1 顶栏资源值保留固定位，不因长数字挤压后面的资源', () => {
  assert.match(css, /--grid-cols-4:\s*minmax\(350px,\s*0\.86fr\)/, '最左列加宽');
  assert.match(css, /\.topbar > \.stat > span:not\(\.drain-warn\)\s*\{[^}]*min-width:\s*40px;[^}]*overflow:\s*visible;/,
    '资源值保留 40px 最小位置但不裁切长数值');
  assert.ok(!/\.topbar > \.stat > span:not\(\.drain-warn\)\s*\{[^}]*text-overflow:\s*ellipsis/.test(css),
    '顶栏资源值不再被省略号截断');
  assert.match(css, /#h-drain-stat\s*\{\s*padding-right:\s*14px;\s*\}/, '耗尽警告预留固定空间');
});

test('v541-2 赞颂取消 80% 门槛，低 FP 也能赞颂；超验升级路径写明', async () => {
  fresh();
  S.faith = 50;
  const low = REL.praiseSun();
  assert.equal(low.ok, true, 'FP 远低于 80% 仍可赞颂');
  assert.equal(S.faith, 0);
  assert.equal(S.devotion, low.gain);
  assert.equal(S.devotion, 5);

  assert.ok(!/thresholdRatio/.test(rel), '代码不再读取 80% 阈值');
  assert.ok(!rel.includes('升级链：圣所产出 FP'), 'v5.4.4：升级链长文案已删除');
  assert.ok(rel.includes('religion-overview-res'), 'v5.4.4：FP/虔诚/超验汇总显示在总览顶部');
  assert.ok(rel.includes('赞颂：把全部 FP 转为虔诚'), '赞颂行不再重复当前值');
  assert.ok(rel.includes('超验（-${fmt(transcendCost())} 虔诚 · 赞颂转化率 ×'), '超验行常显并写成扣减成本+效果');
  assert.match(rel, /data-religion-transcend="1"/, '超验按钮常显');
});

test('v541-3 宗教总览删掉长说明，只保留经济面板', () => {
  const a = rel.indexOf('function overviewHtml()');
  const fn = rel.slice(a, rel.indexOf('// v4.4.0 P3', a));
  assert.ok(!fn.includes('组织时代的信仰经济'), '总览长文案已删除');
  assert.match(fn, /return `\$\{fpEconomyHtml\(\)\}`;/, '总览只渲染 FP 经济面板');
});

test('v541-4 编年史升级项带相关故事/线索，并在所有可交互进度态展示', () => {
  const subscribers = FAITH_LINES.flatMap(line => line.relics || []);
  assert.ok(subscribers.length > 0 && subscribers.every(r => r.clue && r.clue.length > 10), '残页都有线索故事');
  const steps = FAITH_LINES.flatMap(line => (line.eras || []).flatMap(e => e.steps || []));
  assert.ok(steps.length > 0 && steps.every(s => s.story && s.story.length > 10), '推进拍点都有故事');
  assert.match(rel, /const chronStory = \(txt\) => txt \? `<div class="chron-story">\$\{txt\}<\/div>` : '';/,
    '编年史故事统一渲染入口');
  assert.match(rel, /\$\{chronStory\(relic\.clue\)\}/, '残页线索显示');
  assert.match(rel, /\$\{chronStory\(step\.story\)\}/, '拍点故事显示');
  assert.match(css, /\.chron-story\s*\{[^}]*border-left:/, '故事有独立可读样式');
});

test('v541-5 赛车逐车状态覆盖四态和候场，并带档位名/剩余天数', () => {
  fresh();
  const task = () => ({ startMs: 1, durDays: 6 });
  S.racing = {
    cars: {
      f4: [
        { s: 'idle', races: 0, task: null },
        { s: 'racing', races: 0, task: task() },
        { s: 'racing', races: 0, task: null },
        { s: 'rest', races: 1, task: task() },
        { s: 'maint', races: 10, task: task() },
      ],
      f3: [], f2: [], f1: [],
    },
    mem: 0, chain: {}, auto: {}, autoOn: false, autoMaint: false,
    rng: 1, totalRaces: 0, totalWins: 0, round: { n: 0, wins: 0 },
  };
  const list = RACE.raceStatusList('f4', S);
  assert.deepEqual(list.map(x => x.state), ['idle', 'racing', 'racing', 'rest', 'maint']);
  assert.equal(list[2].queued, true, '排队的车单独标记候场');
  assert.equal(list[0].remainDays, null, '空闲车无剩余天数');
  assert.ok(list[1].remainDays > 0, '比赛车有剩余天数');
  assert.match(racePanel, /const label = c\.queued \? '候场' : \(RACE_STATE_LABEL\[c\.state\] \|\| c\.state\);/,
    '状态文案含候场与四态');
  assert.match(racePanel, /<span class="race-car-level">\$\{c\.idx \+ 1\}号车<\/span>/, '逐车行用编号命名每一辆车');
  assert.match(racePanel, /race-car-state-label/, '逐车行显示状态');
  assert.match(racePanel, /race-car-eta/, '逐车行显示剩余天数');
  assert.match(race, /export function raceStatusList\(/, '逐车状态清单只读入口');
  assert.ok(!racePanel.includes('RACE_STATUS_TIP'), '旧图例说明已移除');
});

test('v541-6 AI 两列不被撑破，加减号列对齐；档案无内嵌遮罩壳', () => {
  assert.match(css, /\.ai-action-grid\s*\{\s*display:\s*grid;\s*grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\);/,
    'AI 仍保持两列');
  assert.match(css, /\.ai-crew\s*\{[^}]*justify-content:\s*flex-end;[^}]*min-width:\s*78px;/, '加减号列右对齐且固定宽');
  assert.match(css, /\.ai-crew > b\s*\{[^}]*min-width:\s*28px;[^}]*text-align:\s*center;/, '数字列对齐');
  const prestige = read('src/modules/prestige.js');
  assert.ok(!/class="prg-aux"|prg-aux-head/.test(prestige), '档案不再有内嵌遮罩壳和重复标题');
  assert.match(prestige, /<div id="prg-meta">\s*<div class="prg-aux-sum" id="prg-aux-sum"><\/div>/, '档案直接平铺摘要与页签');
});
