// 5.3 宗教玩法：购买统一走建造队列（入队即扣费、完成生效），且不再消耗深渊余烬。
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.document = { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: () => ({ style: {}, classList: { add() {}, remove() {} } }), body: { classList: { add() {}, remove() {} } }, addEventListener() {} };
globalThis.window = { addEventListener() {} };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.performance = { now: () => Date.now() };
globalThis.requestAnimationFrame = () => 0;

const { S, defaultState } = await import('../src/state.js');
const R = await import('../src/modules/religions.js');
const { secretSanctumCost } = await import('../src/data/religions.js');
const { tickPurchaseQueues } = await import('../src/core/purchaseQueueRuntime.js');

const DAY = 600; // core/time.js：1 游戏天 = 600 游戏秒

function fresh() {
  const d = defaultState();
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, d);
  S.religion = { unlocked: true, temple: 0, seal: 0, templeOff: false };
  S.upgrades = {};
  S.faith = 1e9;
  S.ep = 1e12;
  S.riftEmber = 0;
  return S;
}

test('圣所购买：入队即扣费，完成前等级不变，满 1 游戏天后生效', () => {
  fresh();
  const ep0 = S.ep;
  const r = R.buyTemple();
  assert.equal(r.ok, true, '应入队成功');
  assert.equal(S.religion.temple, 0, '完成前等级不变');
  assert.ok(S.ep < ep0, '入队即扣 EP');
  const q = R.religionQueue();
  assert.equal(q.length, 1, '队列有 1 项');
  tickPurchaseQueues(DAY);
  assert.equal(S.religion.temple, 1, '1 游戏天后圣所 +1 级');
  assert.equal(R.religionQueue().length, 0, '完成后队列清空');
});

test('队列默认 1 槽：第二笔购买被拒绝，reason = 队列已满', () => {
  fresh();
  assert.equal(R.buyTemple().ok, true);
  const epAfter = S.ep;
  const denied = R.buyTemple();
  assert.equal(denied.ok, false);
  assert.equal(denied.reason, '队列已满');
  assert.equal(S.ep, epAfter, '被拒绝时不扣费');
});

test('圣印升级：扣 FP 入队，完成后 +1 级', () => {
  fresh();
  const fp0 = S.faith;
  const r = R.upgradeSeal();
  assert.equal(r.ok, true);
  assert.equal(S.religion.seal, 0, '完成前等级不变');
  assert.ok(S.faith < fp0, '入队即扣 FP');
  tickPurchaseQueues(DAY);
  assert.equal(S.religion.seal, 1);
});

test('隐密圣学：消耗 FP，不消耗余烬', () => {
  fresh();
  S.chapter = 6;
  S.transcend = 1;
  S.devotion = 100;
  S.riftEmber = 0;
  const cost = secretSanctumCost('black_sanctum');
  S.faith = cost;
  const r = R.buySecretSanctum('black_sanctum');
  assert.equal(r.ok, true, '余烬为 0 也能购买（只吃 FP）');
  assert.equal(S.riftEmber, 0, '不扣余烬');
  assert.equal(S.faith, 0, '扣光 FP');
  tickPurchaseQueues(DAY);
  assert.equal(S.secretSanctums.black_sanctum, 1);
});
