// v5.1.0-alpha 反馈（12-10 六补）：
//   ① 异兽投喂批次：5 级以上任务需求 >5 时默认 ×5；可投喂存量不足 5 份时降级为 ×1，
//      按钮不再整颗灰掉（此前 3 份专用零食也点不动）。
//   ② 周期政策面板顶部规则说明整行下线（v5.2.2 起连「距上次选择还需 N 天」倒计时也一并下线）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'fs';
globalThis.document = { getElementById: () => null, createElement: () => ({ style: {}, classList: { add() {}, remove() {} } }), body: { classList: { add() {}, remove() {} } }, addEventListener() {} };
globalThis.window = { addEventListener() {} };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.performance = globalThis.performance || { now: () => Date.now() };

const { S, defaultState } = await import('../src/state.js');
const P = await import('../src/modules/pets.js');

const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

function freshPet({ level = 6, need = 12, spec = 0, gen = 0 } = {}) {
  Object.assign(S, defaultState());
  S.pt = 1e9;
  S.petSnack = gen;
  S.petSnackSpecial = spec ? { hamster: spec } : {};
  S.pets = {
    hamster: { icon: '🐹', name: '庭鼠', level, exp: 0, gen: 1, tier: 1, hunger: 100,
      quest: { total: 4, done: 0, need, prog: 0 } },
  };
  return S.pets.hamster;
}

// v5.2.1 定稿：投喂×5 的三条件 = Lv>=5、专属零食>=5、隐藏任务剩余需求>=5；
//   其余一律 ×1。两种投喂都先吃专属零食。
test('v520-U1 专属零食 >5 且等级 >5 时，一次投喂 5 份', () => {
  const p = freshPet({ spec: 6 });
  assert.equal(P.petFeedBatch(p, 'hamster'), 5, '6 份专用零食 → ×5');
  assert.equal(P.petFeedBatch(p, 'hamster-unknown'), 1, '没有专属零食的异兽 → ×1');
});

test('v515-U2 存量不足 5 份时降级为 ×1（不再整颗按钮不可用）', () => {
  const p = freshPet({ spec: 3 });
  assert.equal(P.petFeedBatch(p, 'hamster'), 1, '3 份专用 → 降级 ×1');
  const r = P.feedPet('hamster', P.petFeedBatch(p, 'hamster'));
  assert.ok(r && r.ok, '存量 3 份时应可投喂');
  assert.equal(r.count, 1, '本次只消耗 1 份');
  assert.equal(S.petSnackSpecial.hamster, 2, '专用零食扣 1');
});

test('v521 投喂×5 三条件：Lv>=5 且 专属>=5 且 剩余任务需求>=5', () => {
  assert.equal(P.petFeedBatch(freshPet({ level: 4, need: 12, spec: 9 }), 'hamster'), 1, 'Lv4 → ×1');
  assert.equal(P.petFeedBatch(freshPet({ level: 5, need: 12, spec: 9 }), 'hamster'), 5, 'Lv5 起可批量');
  assert.equal(P.petFeedBatch(freshPet({ level: 6, need: 12, spec: 9 }), 'hamster'), 5, 'Lv6 → ×5');
  assert.equal(P.petFeedBatch(freshPet({ level: 6, need: 12, spec: 4 }), 'hamster'), 1, '专属不足 5 份 → ×1');
  assert.equal(P.petFeedBatch(freshPet({ level: 6, need: 4, spec: 9 }), 'hamster'), 1, '剩余任务需求 <5 → ×1');
  assert.equal(P.petFeedBatch(freshPet({ level: 6, need: 0, spec: 9 }), 'hamster'), 1, '任务未激活 → ×1');
});

test('v521 投喂始终先消耗专属零食（单份 / 批量同口径）', () => {
  const p = freshPet({ level: 6, need: 12, spec: 6 });
  S.petSnack = 20;
  const r = P.feedPet('hamster', P.petFeedBatch(p, 'hamster'));
  assert.ok(r && r.ok, '批量投喂应成功');
  assert.equal(r.count, 5, '本次消耗 5 份');
  assert.equal(S.petSnackSpecial.hamster, 1, '优先扣专属：6 → 1');
  assert.equal(S.petSnack, 20, '通用零食未被动用');
});

test('v515-U4 存量 0 时 batch 为 1（由渲染侧灰显，不占用 5 份门槛）', () => {
  const p = freshPet({ spec: 0, gen: 0 });
  assert.equal(P.petFeedBatch(p, 'hamster'), 1);
});

test('v515-U5 政策面板规则说明与冷却倒计时整行下线', () => {
  const src = read('src/modules/policies.js');
  assert.doesNotMatch(src, /每轮（晋升后）重选/, '顶部重选说明应删除');
  assert.doesNotMatch(src, /逐组选定/, '逐组选定说明应删除');
  assert.doesNotMatch(src, /'中立'/, '立誓/中立状态文案应删除');
  assert.doesNotMatch(src, /距上次选择还需/, 'v5.2.2：组间冷却倒计时整行应删除');
  assert.doesNotMatch(src, /约\s*\$\{.*\.toFixed\(1\)\}\s*年/, '不应再拼「约 X 年」换算文案');
  assert.match(src, /kind === 'wait' \? '冷却中'/, '冷却态只由卡面角标表达');
});
