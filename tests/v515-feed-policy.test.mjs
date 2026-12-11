// v5.1.0-alpha 反馈（12-10 六补）：
//   ① 异兽投喂批次：5 级以上任务需求 >5 时默认 ×5；可投喂存量不足 5 份时降级为 ×1，
//      按钮不再整颗灰掉（此前 3 份专用零食也点不动）。
//   ② 周期政策面板顶部规则说明整行下线（只说行内冷却倒计时保留）。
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

// v5.2.0（反馈 3）：批次口径改为「只看它自己的心头好」——专属零食 > 5 且等级 > 5 才是 ×5，
//   其余一律 ×1（通用零食再多也不顶替专属，避免玩家囤通用粮时被一次吞掉 5 份）。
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

test('v520-U3 等级不足 5 时仍为 ×1（专属再多也不批量）', () => {
  const low = freshPet({ level: 4, need: 12, spec: 9 });
  assert.equal(P.petFeedBatch(low, 'hamster'), 1, 'Lv4 → ×1');
  const edge = freshPet({ level: 5, spec: 9 });
  assert.equal(P.petFeedBatch(edge, 'hamster'), 1, 'Lv5 是边界（>5 才批量）→ ×1');
  const ok = freshPet({ level: 6, spec: 9 });
  assert.equal(P.petFeedBatch(ok, 'hamster'), 5, 'Lv6 → ×5');
});

test('v515-U4 存量 0 时 batch 为 1（由渲染侧灰显，不占用 5 份门槛）', () => {
  const p = freshPet({ spec: 0, gen: 0 });
  assert.equal(P.petFeedBatch(p, 'hamster'), 1);
});

test('v515-U5 政策面板规则说明整行下线，只留冷却倒计时', () => {
  const src = read('src/modules/policies.js');
  assert.doesNotMatch(src, /每轮（晋升后）重选/, '顶部重选说明应删除');
  assert.doesNotMatch(src, /逐组选定/, '逐组选定说明应删除');
  assert.doesNotMatch(src, /'中立'/, '立誓/中立状态文案应删除');
  assert.match(src, /距上次选择还需/, '组间冷却倒计时保留');
});
