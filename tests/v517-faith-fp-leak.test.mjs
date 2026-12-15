// v5.1.0-alpha 反馈修复守卫：
//   ① 分宗后另一路线封存的宗室线程不该再吃 FP（此前 dutyPool 只按 c.org 过滤，
//      幽灵线程在两侧 UI 都不可见却持续扣 FP，用户实报「没有宗室线程还在扣 FP」）；
//   ② 相对论研读改为「付 CPS 起研 + 在线游戏天推进」，不再点一下即时完成。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

globalThis.localStorage = {
  getItem: () => null, setItem() {}, removeItem() {}, clear() {}, key: () => null, length: 0,
};
globalThis.window = { addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }) };

const { S, defaultState } = await import('../src/state.js');
const FC = await import('../src/modules/faithChronicle.js');
const E = await import('../src/modules/expedition.js');
const R = await import('../src/data/relativity.js');
const { SEC_PER_DAY } = await import('../src/core/time.js');

function fresh() {
  Object.assign(S, defaultState());
  S.ep = 1e9;
  S.faith = 1000;
  S.upgrades = { ...S.upgrades };
  S.cultists = [];
  S.religion = { ...S.religion, unlocked: true };
  const chron = FC.ensureChron();
  chron.lines.zhongtu = {
    days: 999, pages: 3, nextAt: 0, eraState: 'active', eraIdx: 0,
    steps: { era1: { s1: 'done', s2: 'pending' } }, lastCh: 4, gateMet: true, ann: 4,
    org: 'xuanmen', splitOrg: null, splitAt: null,
  };
  FC.ensureBuildings();
  S.religion.buildings.xuelang = { lv: 3, startedAt: null, startLv: 2 }; // 玄门发源地
  S.religion.buildings.rigui = { lv: 3, startedAt: null, startLv: 2 };   // 日轮发源地
  S.religion.orgs = { xuanmen: { lv: 0, startedAt: null, chips: 0, wins: 0, loyalty: 0 } };
  return chron;
}

function thread(id, org) {
  return { id, name: `线程·${id}`, output: 8, mood: '正常', org, level: 1, xp: 0 };
}

test('v517-F1 未分宗：两个组织的宗室线程都计入 FP 耗速', () => {
  fresh();
  S.cultists = [thread(1, 'xuanmen'), thread(2, 'riyue')];
  assert.equal(FC.dutyPool().length, 2, '未分宗时两条路线的线程都在池内');
  assert.ok(Math.abs(FC.dutyFpDrainPerSec() - 0.4) < 1e-9, `应扣 0.4 FP/s，实际 ${FC.dutyFpDrainPerSec()}`);
});

test('v517-F2 分宗后：被封存组织的线程不再计入 FP 耗速', () => {
  const chron = fresh();
  S.cultists = [thread(1, 'xuanmen'), thread(2, 'riyue')];
  chron.lines.zhongtu.splitOrg = 'xuanmen'; // 分宗至玄门，日轮被封存
  assert.equal(FC.dutyPool().length, 1, '幽灵线程应被排除出宗室池');
  assert.ok(Math.abs(FC.dutyFpDrainPerSec() - 0.2) < 1e-9, `只该扣 0.2 FP/s，实际 ${FC.dutyFpDrainPerSec()}`);
});

test('v517-F3 只剩幽灵线程时：stepDuty 不扣 FP 也不产生断供', () => {
  const chron = fresh();
  chron.lines.zhongtu.splitOrg = 'xuanmen';
  S.cultists = [thread(2, 'riyue')]; // 只有被封存组织的线程 → 玩家侧一条都看不到
  S.faith = 100;
  const before = S.faith;
  for (let i = 0; i < 100; i++) FC.stepDuty(1); // 100 秒
  assert.equal(S.faith, before, `无可见宗室线程时 FP 不应下降（${before} → ${S.faith}）`);
  assert.notEqual(S.religion.duty.state, 'dead', '不该因幽灵线程进入断供');
});

test('v517-F4 顶栏气泡口径与 stepDuty 同源（幽灵线程不再显示消耗）', () => {
  const chron = fresh();
  S.cultists = [thread(2, 'riyue')];
  chron.lines.zhongtu.splitOrg = 'xuanmen';
  // main.js 的消耗行只在 dutyFpDrainPerSec() > 0 时出现，同源即不再误报
  assert.equal(FC.dutyFpDrainPerSec(), 0);
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(main, /if \(drain > 0 && \(!duty \|\| duty\.state !== 'dead'\)\)/, '气泡消耗行判据丢失');
});

test('v517-F5 相对论研读消耗游戏天：起研当帧不完成，走完工期才结题', () => {
  Object.assign(S, defaultState());
  S.starchart = { day: 0, fuelUnlocked: false, papers: {} };
  S.starCps = 5000;
  S.chapter = '4';
  S.tech = { deep_space: true };
  S.expeditions = [];
  const p = R.RELATIVITY_PAPERS[0];
  const r = E.buyRelativityPaper(p.id);
  assert.equal(r.ok, true);
  assert.equal(r.days, p.days, '起研返回工期（游戏天）');
  assert.equal(R.relPaperLearned(S, p.id), false, '起研不算完成');
  const cur = E.paperResearchState();
  assert.ok(cur && Math.abs(cur.remain - p.days) < 1e-6);
  E.tickExpeditions((p.days - 0.01) * SEC_PER_DAY);
  assert.equal(R.relPaperLearned(S, p.id), false, '差一点不能结题');
  E.tickExpeditions(0.02 * SEC_PER_DAY);
  assert.equal(R.relPaperLearned(S, p.id), true, '工期走完即完成');
});

test('v517-F6 无远征时研读依然推进（早退分支之前结算）', () => {
  Object.assign(S, defaultState());
  S.starchart = { day: 0, fuelUnlocked: false, papers: {} };
  S.starCps = 5000;
  S.chapter = '4';
  S.tech = { deep_space: true };
  S.expeditions = []; // 没有舰队在飞
  const p = R.RELATIVITY_PAPERS[0];
  E.buyRelativityPaper(p.id);
  E.tickExpeditions((p.days + 0.05) * SEC_PER_DAY);
  assert.equal(R.relPaperLearned(S, p.id), true);
});

test('v517-F7 面板展示工期与研读态（结构守卫）', () => {
  const src = readFileSync(new URL('../src/modules/expedition.js', import.meta.url), 'utf8');
  assert.match(src, /工期 \$\{p\.days \|\| 1\} 游戏天/, '起研按钮旁应标注工期');
  assert.match(src, /data-paper-eta/, '研读中应有剩余天数挂点');
  assert.match(src, /data-paper-fill/, '研读中应有进度条挂点');
  assert.doesNotMatch(src, /研读中 · 剩余/, 'v5.3.1：进度条上方不再写倒计时文案');
  assert.match(src, /<button class="btn disabled" disabled>剩余 <b data-paper-eta>/, '倒计时在按钮内');
  assert.match(src, /正在研读《/, '同时只能研读一篇');
});
