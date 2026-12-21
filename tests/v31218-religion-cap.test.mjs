// v3.12.18：宗教解锁丝滑化防回归——
//   A. 初誓赠礼：唤醒即得 FP_BALANCE.vowGrant 容量并盛满（解锁期不再对着 100 上限攒 4000）；
//   B. 容量门透明化：容量 < 价格时行内提示「差 X 容量（圣龛 Lv.N · Y EP）」，纯数字无机制散文。
// 契约本体（1 小时口径等）在 tests/v31210-fp-balance.test.mjs，本文件只锁 v3.12.18 新增语义。
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, clear() {} };

const { S, defaultState } = await import('../src/state.js');
const { FP_BALANCE } = await import('../src/data/balance.js');
const { faithCap, sealUpgradeCost, vaultLvFor } = await import('../src/data/religions.js');
const { UPGRADES } = await import('../src/data/upgrades.js');
const { bulkGeomCost } = await import('../src/core/pricing.js');
const { capHint } = await import('../src/modules/religions.js');
const { fmt, costMult } = await import('../src/modules/economy.js');

function fresh(unlocked = true) {
  const d = defaultState();
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, d);
  S.religion = { unlocked, temple: 0, seal: 0 };
  S.upgrades = {};
  return S;
}

const vaultCard = UPGRADES.find(u => u.id === 'faith_vault');
const vaultPriceAt = (n) => bulkGeomCost({ base: vaultCard.base, growth: vaultCard.growth, owned: n - 1, qty: 1, mult: 1 });

test('T1 赠礼规模语义：= 圣印首价，且盛满后立即买得起首枚圣印', () => {
  fresh();
  assert.equal(FP_BALANCE.vowGrant, sealUpgradeCost(0));
  S.faith = faithCap();
  assert.ok(S.faith >= sealUpgradeCost(0), '盛满后余额必须覆盖圣印首价（解锁即有首个可做的事）');
});

test('T2 vaultLvFor 反解：赠礼内外边界、圣印加成、与 faithCap 严格一致', () => {
  fresh();
  // 未买圣龛：容量 4100
  assert.equal(vaultLvFor(faithCap()), 0, '当前容量本身可达 → 0 级');
  assert.equal(vaultLvFor(faithCap() + 1), 1, '超 1 点 → 1 级');
  // 1 级后的容量恰好被反解为 1
  const capAt1 = faithCap() + FP_BALANCE.capPerVaultLv;
  assert.equal(vaultLvFor(capAt1), 1);
  assert.equal(vaultLvFor(capAt1 + 1), 2);
  // 圣印 +20/级 参与固定项：seal 3 → 固定 +60，边界随之移动
  S.religion.seal = 3;
  assert.equal(vaultLvFor(faithCap()), 0);
  assert.equal(vaultLvFor(faithCap() + 1), 1);
  S.religion.seal = 0;
  // 反解结果必须与逐级真实容量严格一致（防公式漂移）
  const target = 20000;
  const n = vaultLvFor(target);
  assert.ok(n > 0);
  S.upgrades.faith_vault = n;
  assert.ok(faithCap() >= target, `Lv.${n} 真实容量 ${faithCap()} 必须 ≥ ${target}`);
  S.upgrades.faith_vault = n - 1;
  assert.ok(faithCap() < target, `Lv.${n - 1} 真实容量 ${faithCap()} 必须 < ${target}`);
});

test('T3 圣龛定价同源：反解提示里的 Lv.N 价格与商店 bulkCostCalc 口径一致', () => {
  fresh();
  // 提示采用 bulkGeomCost(owned = n-1)：买第 n 级的实价（未含 costMult 折扣，折扣玩家看到的是原价上限）
  assert.equal(vaultPriceAt(1), vaultCard.base);
  assert.equal(vaultPriceAt(2), Math.ceil(vaultCard.base * vaultCard.growth));
  assert.ok(vaultPriceAt(5) > vaultPriceAt(4), '逐级递增');
});

test('T4 capHint：容量够 → 空串；不够 → 纯数字提示且随等级前进缩短', () => {
  fresh();
  // v5.2.7：圣印第 2 级起成本封顶在「当前上限 × 0.85」，默认档（上限 4,100）已经装得下 →
  //   行内不再出现「差 X 容量」。提示逻辑本身仍要覆盖「容量真的不够」的分支。
  const cost2 = sealUpgradeCost(1);
  assert.ok(cost2 <= faithCap(), '联动口径：第 2 级成本必须装得进当前容量');
  assert.equal(capHint(cost2), '');
  const cost = faithCap() + 5000; // 人为构造「装不下」的价格，锁提示格式
  assert.ok(cost > faithCap(), '前置：该价格超出默认容量');
  const hint = capHint(cost);
  assert.ok(hint.startsWith(' · 差 '), '前缀口径');
  assert.match(hint, /容量/);
  assert.match(hint, /圣龛 Lv\.\d+/);
  assert.match(hint, /EP/);
  assert.ok(!/[。；；]/.test(hint), '不得出现机制散文句读');
  // 恰好装下 → 空串
  const n = vaultLvFor(cost);
  S.upgrades.faith_vault = n;
  assert.equal(capHint(cost), '');
  // 未解锁档不发赠礼也不提示（唤醒前页面不存在这些行，防御性口径）
  fresh(false);
  assert.equal(capHint(sealUpgradeCost(0)), '');
});

test('T5 capHint 价格段与反解等级一致（文本口径锁定）', () => {
  fresh();
  const cost = 100000; // 10 万：需要深层数级的圣龛
  const n = vaultLvFor(cost);
  const hint = capHint(cost);
  assert.ok(hint.includes(`圣龛 Lv.${n}`), `提示应指向 Lv.${n}：${hint}`);
  const price = bulkGeomCost({ base: vaultCard.base, growth: vaultCard.growth, owned: n - 1, qty: 1, mult: costMult(S) });
  assert.ok(hint.includes(fmt(price)), `提示应含第 ${n} 级价格的 fmt 形态 ${fmt(price)}：${hint}`);
});
