// v5.7（用户 12-18 第 30 轮）：AI 上限显示、兵营扩建与船坞/线程联动、线路 Lv.1 数值。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, clear() {} };
globalThis.window = { addEventListener() {} };
globalThis.performance = globalThis.performance || { now: () => Date.now() };
globalThis.document = { getElementById: () => null, querySelector: () => null, body: { appendChild() {} }, addEventListener() {} };

const { S, defaultState } = await import('../src/state.js');
const W = await import('../src/modules/galacticWar.js');
const E = await import('../src/modules/expedition.js');
const { galacticState, starState } = await import('../src/modules/starState.js');
const { lineBonus } = await import('../src/data/starLines.js');
const { STAR_THREADS: THREAD_DEFS } = await import('../src/data/starThreads.js');
const { BALANCE } = await import('../src/data/balance.js');

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
function base() {
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, JSON.parse(JSON.stringify(defaultState())), {
    chapter: '9', expeditionsDone: 24, ep: 1e9, starCps: 1e5, prestige: 0,
    starchart: { day: 0, starCore: 0, gacha: { pity5: 0, pity4: 0, total: 0, seed: 1, owned: {} }, papers: {}, threads: {}, lines: { explore: { lv: 1, points: 0 }, fleet: { lv: 0, points: 0 }, war: { lv: 0, points: 0 }, tech: { lv: 0, points: 0 } } },
  });
}
function addThread() {
  const id = THREAD_DEFS[0].id;
  starState().threads[id] = { lv: 1, active: false, mood: '正常' };
  return id;
}

test('v564-1 线路 Lv.1 即提供加成，不再显示为 0', () => {
  assert.equal(lineBonus('fleet', 1).power, 0.10);
  assert.equal(lineBonus('fleet', 1).capacity, 1);
  assert.ok(lineBonus('explore', 1).cps > 0);
});

test('v564-2 AI 助手头部明确显示已拥有/上限/空闲，上限 30 与说明一致', () => {
  const src = read('src/modules/ai.js');
  assert.equal(BALANCE.ai.assistants.cap, 30);
  assert.ok(src.includes('已拥有 <b') && src.includes('data-ai-assistant-idle'), '头部应带可见语义标签');
  assert.ok(!src.includes('data-ai-assistant-total'), '旧的未标注数字已移除');
  assert.ok(read('src/data/wiki.js').includes('上限 ${BALANCE.ai.assistants.cap} 名'));
  const ach = read('src/data/achievements.js');
  assert.ok(ach.includes("id: 'assistant50',     name: '二十人轮值'"), '旧 50 名助手成就改为可达的 20 名');
  assert.ok(ach.includes("id: 'assistant_cap',   name: '满编班组'"), '满编成就按 30 上限命名');
});

test('v564-3 船坞建造需占空闲线程，建造中按钮灰显，完工释放线程', () => {
  base();
  W.chooseFaction('rebel');
  galacticState().credits = 1e6;
  W.sectorState('mars').controlled = true;
  let r = W.buildShip('scout');
  assert.equal(r.ok, false);
  assert.match(r.reason, /空闲星际线程/);
  const html0 = E.warSectionHtml();
  assert.ok(/data-ship-build="scout"[^>]*disabled/.test(html0), '无空闲线程时建造按钮禁用');
  const tid = addThread();
  r = W.buildShip('scout');
  assert.equal(r.ok, true);
  assert.equal(W.freeStarThreads().length, 0, '监造线程被占用');
  const html = E.warSectionHtml();
  assert.ok(html.includes('建造中'));
  assert.ok(html.includes(`线程 ${THREAD_DEFS[0].name}`), '船坞显示监造线程');
  starState().day += 0.5;
  W.tickGalactic(0);
  assert.deepEqual(W.freeStarThreads(), [tid], '完工后线程回到空闲池');
});

test('v564-4 兵营可扩建：提高产兵/战力，每 2 级给船坞 +1 容量', () => {
  base();
  W.chooseFaction('rebel');
  addThread();
  galacticState().credits = 0;
  S.starCps = 0;
  assert.equal(W.upgradeBarrack().ok, false, '资源不足不能扩建');
  galacticState().credits = 1e6;
  S.starCps = 1e5;
  assert.equal(W.barrackLevel(), 0);
  assert.equal(W.troopLevyPerDay(), 2);
  assert.equal(W.upgradeBarrack().ok, true);
  assert.equal(W.barrackLevel(), 1);
  assert.equal(W.troopLevyPerDay(), 2.3);
  galacticState().troops = 10;
  assert.equal(W.troopPower(), 11);
  assert.equal(W.fleetCapacity(), 6, 'Lv.1 还未给船坞容量');
  assert.equal(W.upgradeBarrack().ok, true);
  assert.equal(W.barrackLevel(), 2);
  assert.equal(W.fleetCapacity(), 7, 'Lv.2 船坞 +1');
  const html = E.barrackSectionHtml();
  assert.ok(html.includes('Lv.2/10'));
  assert.ok(html.includes('扩建兵营'));
  assert.ok(html.includes('船坞容量'));
});

test('v564-5 星区卡不再显示我方伤害预估，仍显示进攻线程', () => {
  base();
  W.chooseFaction('rebel');
  const tid = addThread();
  galacticState().fleet.scout = 1;
  W.sectorState('local').controlled = true;
  assert.equal(W.attackSector('mars').ok, true);
  const html = E.warSectionHtml();
  assert.ok(!html.includes('我方伤害'), '移除无意义的伤害/轮数预估');
  assert.ok(!html.includes('本轮可攻克'));
  assert.ok(html.includes(`线程 ${THREAD_DEFS[0].name}`), '进度显示占用线程');
  assert.ok(html.includes('进攻伤害'));
  assert.ok(html.includes('反攻防御'));
  assert.equal(W.attackInfo('mars').threadId, tid);
});
