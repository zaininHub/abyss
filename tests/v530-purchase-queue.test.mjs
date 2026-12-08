// 5.3 建造队列：游戏天、0.1 天下限、队列上限、按序完成。
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MIN_PURCHASE_DAYS, enqueue, canEnqueue, pendingDays, purchaseDays, queueSummary, tickQueues,
} from '../src/core/purchaseQueue.js';

const fresh = () => ({});

test('购买天数：最低 0.1 天，最高 3 天', () => {
  assert.equal(purchaseDays({ baseDays: 0.01, level: 0 }), MIN_PURCHASE_DAYS);
  assert.equal(purchaseDays({ baseDays: 100, level: 0 }), 3);
  assert.ok(purchaseDays({ baseDays: 0.2, growth: 1.35, level: 3 }) >= 0.1);
});

test('队列上限：默认 1 槽，满了拒绝入队', () => {
  const S = fresh();
  assert.equal(canEnqueue(S, 'pets'), true);
  assert.equal(enqueue(S, 'pets', { itemId: 'hatch', days: 0.2 }).ok, true);
  assert.equal(canEnqueue(S, 'pets'), false);
  const denied = enqueue(S, 'pets', { itemId: 'hatch', days: 0.2 });
  assert.equal(denied.ok, false);
  assert.equal(denied.reason, '队列已满');
});

test('按游戏天推进：队首完成才轮到下一项', () => {
  const S = fresh();
  enqueue(S, 'pets', { itemId: 'a', days: 0.5 }, { size: 2 });
  enqueue(S, 'pets', { itemId: 'b', days: 0.3 }, { size: 2 });
  assert.equal(pendingDays(S, 'pets'), 0.8);

  let done = tickQueues(S, 0.4);
  assert.deepEqual(done.map(d => d.itemId), []);
  assert.equal(queueSummary(S, 'pets').length, 2);

  done = tickQueues(S, 0.1);
  assert.deepEqual(done.map(d => d.itemId), ['a']);
  assert.equal(queueSummary(S, 'pets').length, 1);

  done = tickQueues(S, 0.2);
  assert.deepEqual(done.map(d => d.itemId), []);

  done = tickQueues(S, 0.2);
  assert.deepEqual(done.map(d => d.itemId), ['b']);
  assert.equal(queueSummary(S, 'pets').length, 0);
});

test('连点不会瞬时升 N 级：N 次入队 = N 个队列项', () => {
  const S = fresh();
  for (let i = 0; i < 3; i++) enqueue(S, 'religion', { itemId: 'seal', days: 0.1 }, { size: 3 });
  assert.equal(queueSummary(S, 'religion').length, 3);
  assert.equal(Math.round(queueSummary(S, 'religion').etaDays * 1e6) / 1e6, 0.3);
  assert.equal(enqueue(S, 'religion', { itemId: 'seal', days: 0.1 }, { size: 3 }).ok, false);
});

test('暂停/无效天数不推进队列', () => {
  const S = fresh();
  enqueue(S, 'pets', { itemId: 'a', days: 0.5 });
  assert.deepEqual(tickQueues(S, 0), []);
  assert.equal(queueSummary(S, 'pets').head.remaining, 0.5);
});
