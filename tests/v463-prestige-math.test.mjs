// v4.6.2 重构验收：晋升数学层纯函数化。
// 目标：economy.js 只负责「把 S 摊平成入参」，公式全在 core/prestigeMath.js；
//   本测试用同输入对比两条路径，锁住「重构不改行为」。
import test from 'node:test';
import assert from 'node:assert/strict';

if (!globalThis.localStorage) {
  globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
}

const { defaultState, S } = await import('../src/state.js');
const econ = await import('../src/modules/economy.js');
const math = await import('../src/core/prestigeMath.js');
const { esCapForChapter, ppQuotaLeft, esQuotaLeft } = await import('../src/data/rewardCaps.js');

function seed(over = {}) {
  const fresh = defaultState();
  for (const k of Object.keys(fresh)) delete S[k];
  Object.assign(S, fresh, over);
}

test('v4.6.2 奇偶校验：economy 与纯函数在 1~11 章 × 多档产出下逐位一致', () => {
  for (let ch = 1; ch <= 11; ch++) {
    const chapter = String(ch);
    seed({ chapter, prestige: 0, runEarned: 0 });
    const need = econ.prestigeNeed();
    for (const mult of [0.5, 1, 2, 3.7, 4, 9, 1000]) {
      seed({ chapter, prestige: 0, runEarned: need * mult });
      const pp = econ.prestigeGain();
      const rp = econ.prestigeRpGain();
      const es = econ.esGain();
      const leftPp = ppQuotaLeft(S, chapter);
      assert.equal(pp, math.prestigeGainOf({ runEarned: S.runEarned, need, quotaLeft: leftPp }), `PP ch${ch} ×${mult}`);
      assert.equal(rp, math.prestigeRpGainOf({ runEarned: S.runEarned, need }), `RP ch${ch} ×${mult}`);
      if (ch >= 5) {
        assert.equal(es, math.esGainOf({ runEarned: S.runEarned, esCap: esCapForChapter(chapter), quotaLeft: esQuotaLeft(S, chapter) }), `ES ch${ch} ×${mult}`);
      } else {
        assert.equal(es, 0, `ES 前 4 章为 0（ch${ch}）`);
      }
    }
  }
});

test('v4.6.2 纯函数边界：未达门槛 0、超线封顶、配额用尽保底', () => {
  assert.equal(math.prestigeGainOf({ runEarned: 99, need: 100 }), 0, '未达门槛 PP 0');
  assert.equal(math.prestigeRpGainOf({ runEarned: 99, need: 100 }), 0, '未达门槛 RP 0');
  assert.equal(math.prestigeGainOf({ runEarned: 100, need: 100 }), 1, '刚达门槛 PP 1');
  assert.equal(math.prestigeGainOf({ runEarned: 100 * 400, need: 100 }), 2, '×4 封顶后 PP 2');
  assert.equal(math.prestigeGainOf({ runEarned: 1e9, need: 100, quotaLeft: 0 }), 1, '配额用尽 PP 保底 1');
  assert.equal(math.esGainOf({ runEarned: 1e9, quotaLeft: 0 }), 0, '配额用尽 ES 0');
  assert.equal(math.esGainOf({ runEarned: 1e9, esCap: 16 }), 16, 'ES 按章封顶');
  assert.equal(math.esGainOf({ runEarned: 1e9, immortal: true, esCap: 1e9 }), Math.floor(Math.sqrt(1e9 / 2e5)) * 2, '不朽 ×2');
  assert.equal(math.overshoot(50, 0), 0, '门槛为 0 时安全返回 0');
});

test('v4.6.2 架构守卫：economy 不再内联重复公式（防回退）', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../src/modules/economy.js', import.meta.url), 'utf8');
  assert.ok(src.includes("from '../core/prestigeMath.js'"), 'economy 必须引用纯函数层');
  assert.ok(!src.includes('Math.pow(Math.min(x, X_EFF_CAP), 0.45)'), 'RP 公式不得回流 economy');
  assert.ok(!src.includes('Math.sqrt(S.runEarned / 2e5)'), 'ES 公式不得回流 economy');
});
