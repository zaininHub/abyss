// v3.13.2 用户反馈：自动净化仪内置 CD 20s——两次自动净化之间至少间隔 20 秒（与「腐化涨 5%」涨幅门槛并行）。
// 行为级：真实导入 frameSystems + systemScheduler，单独驱动 auto-purify 系统（纯 Node，不碰 DOM）。
import { test } from 'node:test';
import assert from 'node:assert/strict';

// 先备好 localStorage stub，避免 state.js 顶层 load() 走「存档损坏备份」分支
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };

const fs = await import('../src/systems/frameSystems.js');
const sched = await import('../src/core/systemScheduler.js');
const { S } = await import('../src/state.js');
const { BALANCE } = await import('../src/data/balance.js');

fs.registerFrameSystems({}); // 幂等注册（同 id 替换）；本测试只驱动 auto-purify，不依赖 deps
// allSystems() 是剥掉 run 的只读快照；要驱动系统本体需走 systemsOfPhase 拿原始 entry
const sys = sched.systemsOfPhase(sched.FRAME_PHASES.FRAME).find((s) => s.id === 'auto-purify');
assert.ok(sys && typeof sys.run === 'function', 'auto-purify 系统应已注册');

function freshState({ ep = 1e12 } = {}) {
  S.autoPurify = false; // v4.6.67：历史开关字段不再参与判定——买断自动净化仪即常开
  S.riftUpgrades = { auto_purify: 1 };
  S.ep = ep;
  S.corruption = 0;
  S._autoPurifyMark = 0;
  S._autoPurifyCd = 0;
}
const run = (dt) => sys.run({ S, dt, dirty: {} });

test('平衡表内置 CD 常量 = 20 秒', () => {
  assert.equal(BALANCE.corruption.autoPurifyCdSec, 20);
});

test('无开关：autoPurify=false 也自动净化（买断即常开）', () => {
  freshState();
  assert.equal(S.autoPurify, false);
  S.corruption = 5;
  run(1);
  assert.equal(S.corruption, 0, '未设 autoPurify 也应净化');
});

test('触发后进入 CD：冷却中不净化、不扣 EP', () => {
  freshState();
  S.corruption = 5;
  run(1); // 触发：净化 5%，进入 CD
  assert.equal(S.corruption, 0, '第一次应正常净化');
  assert.ok(S._autoPurifyCd > 0, '净化后应进入 CD');
  S.corruption = 5;
  const epBefore = S.ep;
  run(1); // CD 中：不触发
  assert.equal(S.corruption, 5, 'CD 中不应触发净化');
  assert.equal(S.ep, epBefore, 'CD 中不应扣 EP');
});

test('CD 走完后恢复触发，并再次进入 CD', () => {
  freshState();
  S.corruption = 5;
  run(1);
  assert.equal(S.corruption, 0);
  S.corruption = 10; // 基准线=0，涨 10 ≥ 5
  run(20); // dt 一次性走完 CD
  assert.equal(S.corruption, 5, 'CD 结束后应再次净化');
  assert.equal(S._autoPurifyCd, 20, '再次进入 CD');
});

test('EP 不足的等待分支不消耗 CD', () => {
  freshState({ ep: 0 });
  S.corruption = 5;
  run(1);
  assert.equal(S.corruption, 5, 'EP 不足不净化');
  assert.equal(S._autoPurifyCd, 0, 'EP 不足不应进入 CD');
});

test('开关关闭时不触发，但 CD 照常随时间流逝', () => {
  freshState();
  S.autoPurify = false;
  S.corruption = 5;
  S._autoPurifyCd = 10;
  run(5);
  assert.equal(S.corruption, 5, '关闭时不净化');
  assert.equal(S._autoPurifyCd, 5, 'CD 照常推进');
});
