import test from 'node:test';
import assert from 'node:assert/strict';

import { ledgerAdd, ledgerTake, ledgerFlush } from '../src/core/flowEngine.js';
import { settleResources } from '../src/systems/resourceFlows.js';
import { settleEpFlow } from '../src/modules/economy.js';

function state(ep) {
  return {
    ep, runEarned: 0, allTimeEp: 0, earnedFull: 0,
    upgrades: {}, buildings: {}, tech: {}, resDiscovered: {},
  };
}

test('帧末结算：同帧产出与消耗只各结算一次', () => {
  ledgerFlush();
  const S = state(100);
  ledgerAdd('ep', 50);
  ledgerTake('ep', 30);
  settleResources(S);
  assert.equal(S.ep, 120, '100 + 50 - 30，不能把消耗重复扣除');
  assert.equal(S.runEarned, 50, '总产出应完整计入累计获得，消费另行统计');
  assert.equal(S.allTimeEp, 50);
});

test('帧末结算：同帧收入可支付消费但余额不透支', () => {
  ledgerFlush();
  const S = state(10);
  ledgerAdd('ep', 20);
  ledgerTake('ep', 25);
  settleResources(S);
  assert.equal(S.ep, 5, '10 + 20 - 25 应留 5 EP');
  assert.equal(S.runEarned, 20, '总产出仍应完整计入累计获得');
});

test('帧末结算：无收入时消费最多扣到当前余额', () => {
  ledgerFlush();
  const S = state(10);
  ledgerTake('ep', 25);
  settleResources(S);
  assert.equal(S.ep, 0);
  assert.equal(S.runEarned, 0);
});

test('帧末结算：EP 余额只由净结算入口写入一次', () => {
  const S = state(100);
  const result = settleEpFlow(50, 30, S);
  assert.equal(S.ep, 120);
  assert.equal(result.spent, 30);
  assert.equal(result.credited, 50, '余额虽按净额单写，但完整收入仍进入容量/累计口径');
  assert.equal(S.runEarned, 50, '用于抵消费的收入仍完整记为获得');
  assert.equal(S._spentRes.ep, 30);
});
