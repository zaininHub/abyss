import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameLoop } from '../src/core/gameLoop.js';

function mk(over = {}) {
  const calls = [];
  const S = { paused: false, _riftCatchup: 0, _lastActionAt: 0, ...(over.S || {}) };
  const dirty = {};
  const loop = createGameLoop({
    S, dirty,
    log: () => {}, toast: () => {},
    render: () => calls.push('render'),
    updatePausePreview: () => calls.push('preview'),
    triggerTentacleTap: () => {},
    runFlows: (ctx, phase) => calls.push('flow:' + phase),
    FLOW_PHASES: { EP_PRODUCE: 'EP_PRODUCE', EP_AUX: 'EP_AUX', PRODUCERS: 'PRODUCERS', CONVERTERS: 'CONVERTERS' },
    runSystems: (ctx, phase) => calls.push('sys:' + phase),
    FRAME_PHASES: { AFTER_EP_AUX: 'AFTER_EP_AUX', AFTER_PRODUCERS: 'AFTER_PRODUCERS', FRAME: 'FRAME' },
    shiftAbsoluteClocks: (s, shift) => { s._shifted = (s._shifted || 0) + shift; },
    isCollapseOpen: () => false,
  });
  return { loop, calls, S, dirty };
}

test('v4.6.11 tick 按固定顺序跑完 4 流 + 3 系统', () => {
  const { loop, calls } = mk();
  const t0 = loop.lastTick;
  loop.tick(t0 + 100);
  assert.deepEqual(calls, [
    'flow:EP_PRODUCE', 'flow:EP_AUX', 'sys:AFTER_EP_AUX',
    'flow:PRODUCERS', 'sys:AFTER_PRODUCERS', 'flow:CONVERTERS', 'sys:FRAME',
  ]);
});

test('v4.6.11 dt 钳在 0~10s，超时记入裂隙补时', () => {
  const { loop, S } = mk();
  const t0 = loop.lastTick;
  loop.tick(t0 + 60000); // 60s
  assert.equal(loop.frameCtx.dt, 10);
  assert.equal(S._riftCatchup, 50);
  loop.tick(loop.lastTick - 5000); // 回拨
  assert.equal(loop.frameCtx.dt, 0);
});

test('v4.6.11 暂停态只刷新预览，不跑结算', () => {
  const { loop, calls, S, dirty } = mk({ S: { paused: true } });
  loop.tick(loop.lastTick + 100);
  assert.deepEqual(calls, ['preview', 'render']);
  assert.equal(dirty.top, true);
  assert.equal(dirty.prestige, true);
});

test('v4.6.11 模态暂停：pause 后 tick 不结算，resume 顺延绝对时钟', () => {
  const { loop, calls, S } = mk();
  const realNow = Date.now;
  let now = 1_000_000;
  Date.now = () => now;
  try {
  loop.pause();
  assert.equal(loop.paused, true);
  loop.tick(loop.lastTick + 1000);
  assert.deepEqual(calls, []);
  now += 5000; // 弹框开 5 秒
  loop.resume();
  assert.equal(loop.paused, false);
  assert.equal(S._shifted, 5000, '恢复时应顺延 5s 绝对时间戳');
  loop.tick(loop.lastTick + 100);
  assert.ok(calls.includes('flow:EP_PRODUCE'));
  } finally { Date.now = realNow; }
});
