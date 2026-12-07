// v4.8.13 星图反馈：
//   ① 远征计时改为「在线游戏天」（暂停/离线冻结，不再按真实毫秒）；
//   ② 燃料模式改为 CPS 一次性买断；
//   ③ 星系分组延迟到首次获得专属资源后显示；
//   ④ 删除纯说明性的「跃迁引擎 · 相对论航法」区块。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

global.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, clear() {} };
global.window = { addEventListener() {} };

const { S } = await import('../src/state.js');
const E = await import('../src/modules/expedition.js');
const cosmos = await import('../src/modules/cosmos.js');

function setup(extra = {}) {
  Object.assign(S, {
    chapter: '4', tech: { deep_space: true }, upgrades: { rp_vault: 1, pt_vault: 1 },
    ep: 1e9, rp: 1e6, pt: 1e5, es: 0, faith: 0, prestige: 1,
    expeditions: [], expeditionsDone: 0, galaxyDone: {}, colonies: {},
    starCps: 0, starRes: {}, jumpUses: 0, fuelMode: false, rpTheories: {},
    activePets: [], pets: {}, starCpsMode: undefined,
  }, extra);
  S.starchart = extra.starchart === undefined ? { day: 0, fuelUnlocked: false } : extra.starchart;
}

test('v4.8.13 在线游戏天：只有 tickExpeditions(dt) 推进，暂停/离线（不调用）冻结', () => {
  setup();
  assert.equal(E.starDay(), 0);
  E.tickExpeditions(0);
  assert.equal(E.starDay(), 0, 'dt=0 不推进');
  E.tickExpeditions(600);
  assert.equal(E.starDay(), 1, '600 真实秒 = 1 在线游戏天');
  // 不调用 tick 等价于离线/暂停：天数保持不变
  assert.equal(E.starDay(), 1);
});

test('v4.8.13 远征按在线游戏天完成，不再依赖 Date.now 毫秒', () => {
  setup();
  const r = E.launchExpedition('moon');
  assert.equal(r.ok, true, '月球应可出发');
  assert.equal(S.expeditions.length, 1);
  const ex = S.expeditions[0];
  assert.ok(Number.isFinite(ex.startDay) && Number.isFinite(ex.durDays), '记录必须落游戏天字段');
  assert.equal(ex.durDays, 1, '月球 1 游戏天');

  E.tickExpeditions(599);
  assert.equal(S.expeditions.length, 1, '差 1 秒不返航');
  E.tickExpeditions(1);
  assert.equal(S.expeditions.length, 0, '满 1 在线游戏天返航');
  assert.equal(S.expeditionsDone, 1);
  assert.equal(S.galaxyDone.moon, 1);
  assert.ok((S.starCps || 0) > 0, '返航结算 CPS');
});

test('v4.8.13 旧档在途远征按剩余真实毫秒折算成剩余游戏天', () => {
  setup();
  S.starchart = { day: 5, fuelUnlocked: false };
  S.expeditions = [{ galaxyId: 'moon', startsAt: Date.now() - 300000, duration: 600000 }];
  E.tickExpeditions(0);
  const ex = S.expeditions[0];
  assert.ok(Number.isFinite(ex.startDay) && Number.isFinite(ex.durDays), '旧字段应迁移为游戏天字段');
  assert.equal(ex.startDay, 5);
  assert.ok(Math.abs(ex.durDays - 0.5) < 0.01, '剩余 300000ms = 0.5 游戏天');
  assert.equal('startsAt' in ex, false, '旧时间戳应清理');
  E.tickExpeditions(300);
  assert.equal(S.expeditions.length, 0, '再在线 0.5 天即返航');
});

test('v4.8.13 燃料模式需要 CPS 一次性买断', () => {
  setup();
  assert.equal(E.fuelUnlocked(), false);
  assert.equal(E.buyFuelMode().ok, false, 'CPS 不足不能解锁');
  S.starCps = E.fuelUnlockCost();
  const r = E.buyFuelMode();
  assert.equal(r.ok, true);
  assert.equal(E.fuelUnlocked(), true);
  assert.equal(S.starCps, 0, '扣除买断费');
  assert.equal(E.buyFuelMode().ok, false, '不可重复买断');
});

test('v4.8.13 星系分组只在首次获得专属资源后才有内容', () => {
  setup();
  assert.equal(E.starResSeen(), false, '空库存不显示');
  S.starRes = { stardust: 0, exo: 0 };
  assert.equal(E.starResSeen(), false, '全 0 仍不显示');
  S.starRes.stardust = 1;
  assert.equal(E.starResSeen(), true, '拿到任一专属资源后显示');
});

test('v4.8.13 相对论说明块已删除；燃料解锁入口存在', () => {
  const src = readFileSync(new URL('../src/modules/expedition.js', import.meta.url), 'utf8');
  assert.equal(src.includes('相对论航法'), false, '说明性跃迁区块应删除');
  assert.ok(src.includes('data-fuel-unlock'), '未解锁时应展示燃料买断入口');
  assert.ok(src.includes('FUEL_UNLOCK_COST'), '买断成本应有单一常量');
});

test('v4.8.13 宇宙探索未解锁/星球过少时不提前露出', () => {
  const src = readFileSync(new URL('../src/modules/cosmos.js', import.meta.url), 'utf8');
  assert.match(src, /if \(!cosmosShown\(\)\) return '';/, '未解锁或探索星球不足时不渲染');
  const C = cosmos;
  Object.assign(S, { tech: { deep_space: true }, upgrades: { rp_vault: 1, pt_vault: 1 }, resDiscovered: { rp: true }, chapter: '12', galaxyDone: {} });
  assert.equal(C.cosmosShown(), false, '未探索星球时隐藏');
  S.galaxyDone = { moon: 1, mars: 1 };
  assert.equal(C.cosmosShown(), false, '仅探索 2 个星球时仍隐藏');
  S.galaxyDone = { moon: 1, mars: 1, jupiter: 1 };
  assert.equal(C.cosmosShown(), true, '探索 3 个星球后展示');
});
