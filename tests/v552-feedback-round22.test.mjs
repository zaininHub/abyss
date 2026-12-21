// v5.5 星际线程升级写 CPS；清理换边文案；星区/船坞/英雄逐步解锁 + 商店式卡面。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, clear() {} };
globalThis.window = { addEventListener() {} };
globalThis.document = { getElementById: () => null, createElement: () => ({ style: {}, classList: { add() {}, remove() {} } }), body: { classList: { add() {}, remove() {} } }, addEventListener() {} };

const { S, defaultState } = await import('../src/state.js');
const W = await import('../src/modules/galacticWar.js');
const E = await import('../src/modules/expedition.js');
const { galacticState, starState } = await import('../src/modules/starState.js');
const { STAR_THREADS } = await import('../src/data/starThreads.js');

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

function reset(extra = {}) {
  const d = defaultState();
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, d, { chapter: '9', expeditionsDone: 24, starCps: 1e6, ep: 1e9, ...extra });
}

test('v552-1 星际线程升级按钮写明 CPS 消耗', () => {
  const src = read('src/modules/expedition.js');
  assert.ok(src.includes('升级 · ${fmt(starThreadUpgradeCost(t.lv))} CPS'), '线程升级按钮带 CPS 单位');
});

test('v552-2 换边文案不再出现 undefined EP / ∞', () => {
  const src = read('src/modules/expedition.js');
  assert.ok(src.includes('换边：${FACTION_SWITCH_COST.credits} 信用点 + ${FACTION_SWITCH_COST.cps} CPS'), '换边文案只保留信用点与 CPS');
  assert.ok(!src.includes('FACTION_SWITCH_COST.ep'), '不再读取不存在的 ep 字段');
  reset();
  const html = E.warSectionHtml();
  assert.ok(html.includes('换边：8000 信用点 + 500 CPS'), '实际渲染文案正确');
  assert.ok(!html.includes('∞'), '不再出现 ∞');
});

test('v552-3 星区/船坞/英雄逐步解锁（本地泡需先攻占）', () => {
  reset({ chapter: '5', expeditionsDone: 12 });
  W.chooseFaction('rebel');
  assert.equal(W.sectorUnlocked('local'), true);
  assert.equal(W.sectorUnlocked('mars'), false, '火星需先控制本地泡');
  assert.equal(W.sectorUnlocked('jupiter'), false, '木星需先控制火星');
  assert.equal(W.shipUnlocked('scout'), true);
  assert.equal(W.shipUnlocked('corvette'), false, '护卫舰需先控制 1 个外星星区');
  assert.equal(W.heroUnlocked('pilot'), true);
  assert.equal(W.heroUnlocked('commander'), false, '指挥官需先控制 1 个外星星区');
  assert.equal(W.buildShip('corvette').ok, false, '未解锁舰船不可建造');
  W.sectorState('local').controlled = true;
  assert.equal(W.sectorUnlocked('mars'), true, '控制本地泡后解锁火星');
  assert.equal(W.shipUnlocked('corvette'), false, '本地泡不计外星星区');
  W.sectorState('mars').controlled = true;
  galacticState().credits = 1e6;
  starState().threads[STAR_THREADS[0].id] = { lv: 1, active: false, mood: '正常' };
  assert.equal(W.sectorUnlocked('jupiter'), true, '控制火星后解锁木星');
  assert.equal(W.shipUnlocked('corvette'), true, '控制火星后解锁护卫舰');
  assert.equal(W.heroUnlocked('commander'), true, '控制火星后解锁指挥官');
  assert.equal(W.buildShip('corvette').ok, true, '解锁后可建造');
  // 未控制火星前不能跳过顺序进攻木星
  reset({ chapter: '5', expeditionsDone: 12 });
  W.chooseFaction('rebel');
  assert.equal(W.attackSector('jupiter').ok, false, '未解锁星区不可进攻');
});

test('v552-4 星区/船坞/英雄统一商店式卡面，消耗/获取再看板', () => {
  reset({ chapter: '9', expeditionsDone: 24 });
  W.chooseFaction('rebel');
  const html = E.warSectionHtml();
  assert.ok(html.includes('shop-grid star-war-grid'), '三块共用商店网格');
  assert.ok(html.includes('star-war-card'), '统一卡面类名');
  assert.ok(html.includes('获取：+0.05 信用点/s'), '星区写获取收益');
  assert.ok(html.includes('获取：战力 10 · 建造 0.5 天'), '舰船写获取');
  assert.ok(html.includes('消耗：160 信用点 + 20 CPS'), '舰船写消耗（第 25 轮涨价后）');
  assert.ok(html.includes('消耗：3 凯伯'), '英雄写消耗');
  assert.ok(html.includes('获取：舰队战力 +10%'), '英雄写获取');
  assert.ok(!html.includes('class="off-upg"'), '不再混用 off-upg 行卡片');
  // 初始（仅母港）只显示已解锁项
  assert.ok(html.includes('data-sector-attack="local"'));
  assert.ok(!html.includes('驻军来源：'), '星区解释性文案已删除');
  assert.ok(!html.includes('data-sector-attack="mars"'), '火星需先控制本地泡');
  assert.ok(!html.includes('data-sector-attack="jupiter"'), '未解锁星区不渲染');
  assert.ok(html.includes('data-ship-build="scout"'));
  assert.ok(!html.includes('data-ship-build="corvette"'), '未解锁舰船不渲染');
  assert.ok(html.includes('data-hero-recruit="pilot"'));
  assert.ok(!html.includes('data-hero-recruit="commander"'), '未解锁英雄不渲染');
});
