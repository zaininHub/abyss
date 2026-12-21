// v4.6.37 用户反馈：
// ① 遗物/净化节点是 DM 的两大消费口，但 buyRelic/buyPurifier 只减 S.dm、不记账
//    （spendRes/buyRes），dm.spend「遗物锻造」与 dm.buy「遗物收藏」任务进度永远不动——
//    用户实测「购买了净化节点不增加个数」。
// ② dm.buy「遗物收藏」目标 1-2 → 恒 1（单件 150 DM 起，窗口内买两件不现实）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Node 环境无 localStorage，buyRelic/buyPurifier 内部 save() 需要 → 注入最小桩（同 v484 范式）
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.performance = { now: () => Date.now() };


const S = (await import('../src/state.js')).S;
const { defaultState } = await import('../src/state.js');
const relics = await import('../src/modules/relics.js');
const { PURIFIER_DEFS } = await import('../src/data/relics.js');

function base() {
  Object.assign(S, defaultState());
}

test('R1 buyRelic 记账：_spentRes.dm 与 _buyRes.dm 同步递增', async () => {
  base();
  // v5.2.0（反馈 11）：遗物改为 DM + 余烬双价，夹具补余烬余额
  Object.assign(S, { chapter: '6', dm: 100000, riftEmber: 100000, relics: {}, upgrades: {},
    resDiscovered: { dm: true }, riftsSealed: 3, religion: { unlocked: true } });
  const before = S.dm;
  const emberBefore = S.riftEmber;
  const r = relics.buyRelic('tome');
  assert.equal(r.ok, true, '深渊古卷购买成功');
  assert.equal(S.dm, before - 150, 'DM 已扣');
  assert.equal(S.riftEmber, emberBefore - 1, '余烬已扣（v5.2.2：首级 1，赛车年产出量级）');
  assert.equal((S._spentRes && S._spentRes.dm) || 0, 150, 'spendRes 记账（遗物锻造任务口径）');
  assert.equal((S._buyRes && S._buyRes.dm) || 0, 1, 'buyRes 记账（遗物收藏任务口径）');
});

test('R2 buyPurifier 记账：同口径计入 _spentRes.dm / _buyRes.dm', async () => {
  base();
  Object.assign(S, { chapter: '6', dm: 100000, relics: {}, upgrades: {},
    resDiscovered: { dm: true }, riftsSealed: 3 });
  const def = PURIFIER_DEFS[0]; // [id, name, base, rate]
  const cost = Math.ceil(def[2] * 1.8 ** 0);
  const r = relics.buyPurifier(def[0]);
  assert.equal(r.ok, true, '净化节点购买成功');
  assert.equal((S._spentRes && S._spentRes.dm) || 0, cost, 'spendRes 记账（用户实测此前不增加个数）');
  assert.equal((S._buyRes && S._buyRes.dm) || 0, 1, 'buyRes 记账');
  assert.equal(S.upgrades[def[0]], 1);
});

test('R3 遗物收藏（dm.buy）目标恒 1；其余 buy 类维持 1-2', () => {
  const src = readFileSync(new URL('../src/modules/projects.js', import.meta.url), 'utf8');
  const at = src.indexOf("pick.metric === 'buy'");
  assert.ok(at > 0, 'buy 目标分支存在');
  const seg = src.slice(at - 40, at + 320);
  assert.match(seg, /pick\.key === 'dm' \? 1/, 'dm.buy 目标降为 1');
  assert.match(seg, /1 \+ Math\.floor\(Math\.random\(\) \* 2\)/, '其余 buy 类保持 1-2');
});

test('R4 遗物/净化节点购买路径必须走 spendRes+buyRes（源码守卫，防回归）', () => {
  const src = readFileSync(new URL('../src/modules/relics.js', import.meta.url), 'utf8');
  for (const fn of ['export function buyRelic', 'export function buyPurifier']) {
    const at = src.indexOf(fn);
    assert.ok(at > 0, `${fn} 存在`);
    const seg = src.slice(at, at + 1800);
    assert.match(seg, /spendRes\('dm', cost\)/, `${fn} 必须调用 spendRes('dm', cost)`);
    assert.match(seg, /buyRes\('dm'\)/, `${fn} 必须调用 buyRes('dm')`);
  }
});
