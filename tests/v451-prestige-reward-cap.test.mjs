// v4.6.0：晋升奖励限幅验收 —— 单次上限 + 每章计奖次数。
// 口径：
//   1) 超线倍数 xEff = min(runEarned/need, 4)，奖励不再随 EP 绝对值指数增长；
//   2) 单次 PP ≤ 12、RP ≤ 6、ES ≤ 按章上限（第 1~2 章 6，3~4 章 10，5~6 章 16 … 11 章起 48）；
//   3) 每章最多计 12 次晋升奖励，第 13 次起只给 1 PP、0 ES。
import test from 'node:test';
import assert from 'node:assert/strict';

if (!globalThis.localStorage) {
  globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
}

const { defaultState, S } = await import('../src/state.js');
const { prestigeGain, prestigeRpGain, esGain, prestigeNeed } = await import('../src/modules/economy.js');
const { esCapForChapter, PP_CAP, RP_CAP, CHAPTER_REWARD_COUNT } = await import('../src/data/rewardCaps.js');

function seed(over = {}) {
  const fresh = defaultState();
  for (const k of Object.keys(fresh)) delete S[k];
  Object.assign(S, fresh, over);
}

test('v4.6.0 单次 PP/RP 封顶：超线 1000 倍时落在 ×4 倍口径，且不超过硬上限', () => {
  seed({ chapter: '5', runEarned: 1e18, prestigePoints: 0 });
  // 无建筑乘区时 sqrt(4)=2；有乘区时被 PP_CAP 截断
  assert.equal(prestigeGain(), Math.round(Math.sqrt(4)), 'PP 按 ×4 倍超线计奖');
  assert.ok(prestigeGain() <= PP_CAP, 'PP 不超过 12');
  assert.ok(prestigeRpGain() <= RP_CAP, 'RP 不超过 6');
});

test('v4.6.0 超线倍数封顶：4 倍与 1000 倍的 PP 相同', () => {
  seed({ chapter: '5', runEarned: prestigeNeed() * 4 });
  const four = prestigeGain();
  seed({ chapter: '5', runEarned: prestigeNeed() * 1000 });
  const thousand = prestigeGain();
  assert.equal(four, thousand, '超线 4 倍以上不再增加奖励');
});

test('v4.6.0 ES 改为第 5 章起发放：前 4 章晋升不给 ES', () => {
  for (const ch of ['1', '2', '3', '4']) {
    seed({ chapter: ch, runEarned: 1e18, es: 0 });
    assert.equal(esGain(), 0, `第 ${ch} 章不产出 ES（永恒矩阵是中期内容）`);
  }
});

test('v4.6.0 ES 按章封顶：ch1→6 / ch3→10 / ch5→16 / ch7→24 / ch9→34 / ch11+→48', () => {
  assert.equal(esCapForChapter(1), 6);
  assert.equal(esCapForChapter(3), 10);
  assert.equal(esCapForChapter(5), 16);
  assert.equal(esCapForChapter(7), 24);
  assert.equal(esCapForChapter(9), 34);
  assert.equal(esCapForChapter(11), 48);
  assert.equal(esCapForChapter(18), 48);
  seed({ chapter: '5', runEarned: 1e18, es: 0 });
  assert.equal(esGain(), 16, 'ch5 单次 ES 不得超过 16');
  seed({ chapter: '5', runEarned: 1e18, es: 0 });
  assert.ok(esGain() <= 16, 'ch5 单次 ES 不超过 16');
});

test('v4.6.0 章节奖励配额：用尽后 PP 只给保底 1、ES 归 0', async () => {
  const { ppQuota, esQuota } = await import('../src/data/rewardCaps.js');
  assert.equal(ppQuota(5), 28, '第 5 章 PP 配额 = 8 + 4×5');
  assert.equal(esQuota(5), 21, '第 5 章 ES 配额 = 6 + 3×5');
  seed({ chapter: '5', runEarned: 1e18, es: 0 });
  assert.ok(prestigeGain() <= 28, '单次不超过本章 PP 配额');
  seed({ chapter: '5', runEarned: 1e18, es: 0, chPpAwarded: 28, chEsAwarded: 21 });
  assert.equal(prestigeGain(), 1, '配额用尽后只给保底 1 PP');
  assert.equal(esGain(), 0, '配额用尽后不再给 ES');
});

test('v4.6.0 低产出章节不被上限抬高：未达 need 仍是 0', () => {
  seed({ chapter: '2', runEarned: 1, prestigePoints: 0 });
  assert.equal(prestigeGain(), 0, '未达到 need 时不给保底');
});

test('v4.6.0 配额审计：累计 ES 足以支撑第 11 章 150 ES；PP 足以买断集市等模块', async () => {
  const { ppQuota, esQuota } = await import('../src/data/rewardCaps.js');
  const sumEs = (from, to) => { let n = 0; for (let ch = from; ch <= to; ch++) n += esQuota(ch); return n; };
  const sumPp = (from, to) => { let n = 0; for (let ch = from; ch <= to; ch++) n += ppQuota(ch); return n; };
  assert.ok(sumEs(5, 11) >= 150, `ES 只从第 5 章发：ch5~11 累计 ${sumEs(5, 11)} 应 ≥ 150（第 11 章门槛）`);
  assert.ok(sumPp(1, 7) >= 5, `PP 累计 ${sumPp(1, 7)} 应够买断集市模块（5 PP）`);
  for (let ch = 2; ch <= 51; ch++) {
    assert.ok(ppQuota(ch) > ppQuota(ch - 1), `PP 配额应随章号单调增（第 ${ch} 章）`);
    assert.ok(esQuota(ch) > esQuota(ch - 1), `ES 配额应随章号单调增（第 ${ch} 章）`);
  }
});
