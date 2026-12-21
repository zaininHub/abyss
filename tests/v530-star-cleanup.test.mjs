// 5.3 星际资源清理：门票只留 EP/RP、殖民地不产 RP、燃料模式内部化、子货币不吃全局乘区。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, clear() {} };
globalThis.window = { addEventListener() {} };

const { S, defaultState } = await import('../src/state.js');
const E = await import('../src/modules/expedition.js');
const { globalMult } = await import('../src/modules/economy.js');

function fresh(extra = {}) {
  const d = defaultState();
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, d, { chapter: '7', ep: 1e15, rp: 1e12, starCps: 1000, starRes: {}, ...extra });
  return S;
}

test('门票只含 EP/RP：星系表无 pt/es，殖民地无 colonyRp', () => {
  for (const g of E.GALAXIES) {
    assert.equal(g.cost.pt, undefined, `${g.id} 不应有 PT 门票`);
    assert.equal(g.es, undefined, `${g.id} 不应用 ES 作为门票/奖励`);
    assert.equal(g.colonyRp, undefined, `${g.id} 殖民地不应有 RP 产出字段`);
    assert.ok(!('pt' in E.galaxyCost(g)), `${g.id} 计算后成本不含 PT`);
  }
});

test('殖民地不再产 RP', () => {
  fresh({ colonies: { moon: true, mars: true } });
  assert.equal(E.colonyRpPerSec(), 0);
  const rp0 = S.rp;
  E.tickColonies(100);
  assert.equal(S.rp, rp0, 'tickColonies 不再写入 RP');
});

test('燃料模式不再进入全局乘区', () => {
  fresh({ starCps: 1000, fuelMode: false });
  const base = globalMult();
  S.fuelMode = true;
  S.starCps = 1000;
  assert.equal(globalMult(), base, '开启燃料模式不得改变 globalMult');
  assert.equal(E.fuelModeMult(), 1.5, '燃料模式只放大星际内部');
  S.starCps = 0;
  assert.equal(E.fuelModeMult(), 1, 'CPS 为空时内部加成失效');
});

test('子货币不吃全局研究/异兽乘区', () => {
  fresh({ rpTheories: { rp_starres: 8 }, activePets: ['p1'], pets: { p1: {} } });
  const moon = E.GALAXIES[0];
  assert.equal(E.starResMult(), 1, '星蕴提纯不再放大星际资源');
  const base = moon.resBase;
  assert.equal(E.expeditionResReward(moon)[0].n, base, '专属资源奖励 = 基础值');
});

test('静态扫描：燃料模式不进入 economy.globalMult，殖民地无 colonyRp 引用', () => {
  const eco = readFileSync(new URL('../src/modules/economy.js', import.meta.url), 'utf8');
  assert.ok(!/fuelMode[\s\S]{0,80}m \*= 1\.5/.test(eco), 'globalMult 内不得再有 fuelMode ×1.5');
  const exp = readFileSync(new URL('../src/modules/expedition.js', import.meta.url), 'utf8');
  assert.ok(!/g\.colonyRp/.test(exp), 'expedition 不再读取 colonyRp');
  assert.ok(!/cost:\s*{[^}]*pt:/.test(exp), '星系表不再声明 PT 门票');
});
