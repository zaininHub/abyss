// v5.0 星际征召（抽卡）：盲盒 / 保底 / 等级。
// 设计约束（用户定稿）：
//   · 伪随机：持久化种子的 mulberry32，不用 Math.random；测试可注入固定种子复现。
//   · 5★ 基础 1.5%，60 抽软保底、70 抽硬保底；4★ 13%，10 抽保底。
//   · 十连至少 1 个 4★ 或 5★；同一次十连允许多个 5★，各自独立结算。
//   · 3★ 只出资源卡，永远不新增线程。
import { FIVE_STAR_THREADS, FOUR_STAR_THREADS, STAR_RESOURCE_CARDS } from './starThreads.js';

export const GACHA = Object.freeze({
  singleCost: 10,
  tenCost: 90,
  fiveRate: 0.015,
  fourRate: 0.13,
  fiveHardPity: 70,
  fiveSoftPity: 60,
  fourPity: 10,
});

/** mulberry32：可序列化种子的确定性伪随机。 */
export function makeRng(seed) {
  let a = (Number(seed) >>> 0) || 0x9e3779b9;
  return {
    next() {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    state() { return a >>> 0; },
  };
}

export function defaultGachaState(seed = 0) {
  return { pity5: 0, pity4: 0, total: 0, seed: Number(seed) >>> 0, owned: {} };
}

export function gachaCost(count) {
  return count >= 10 ? GACHA.tenCost : GACHA.singleCost * Math.max(0, count);
}

/** 第 n 抽出 5★ 的概率（含软保底递增；硬保底在 rollRarity 里直接返回 5）。 */
export function fiveRateAt(pity5) {
  const p = Math.max(0, Number(pity5) || 0);
  if (p + 1 >= GACHA.fiveHardPity) return 1;
  if (p < GACHA.fiveSoftPity) return GACHA.fiveRate;
  return Math.min(1, GACHA.fiveRate + (p - GACHA.fiveSoftPity + 1) * 0.06);
}

function rollRarity(gacha, rng) {
  if ((gacha.pity5 || 0) + 1 >= GACHA.fiveHardPity) return 5;
  const p5 = fiveRateAt(gacha.pity5);
  const r = rng.next();
  if (r < p5) return 5;
  if ((gacha.pity4 || 0) + 1 >= GACHA.fourPity) return 4;
  if (r < p5 + GACHA.fourRate) return 4;
  return 3;
}

function advancePity(gacha, rarity) {
  if (rarity === 5) { gacha.pity5 = 0; gacha.pity4 = 0; }
  else if (rarity === 4) { gacha.pity5 = (gacha.pity5 || 0) + 1; gacha.pity4 = 0; }
  else { gacha.pity5 = (gacha.pity5 || 0) + 1; gacha.pity4 = (gacha.pity4 || 0) + 1; }
}

function pick(pool, rng) {
  return pool[Math.floor(rng.next() * pool.length) % pool.length];
}

/**
 * 抽卡纯函数：返回结果数组，并原地推进保底计数与种子。
 * @param {object} gacha 持久化的抽卡状态（pity5 / pity4 / total / seed）
 * @param {number} count 1 或 10（其它值按实际次数抽，不额外打折）
 * @param {number} [seedOverride] 测试用固定种子
 */
export function drawGacha(gacha, count, seedOverride) {
  const g = gacha && typeof gacha === 'object' ? gacha : defaultGachaState();
  if (!Number.isFinite(g.pity5)) g.pity5 = 0;
  if (!Number.isFinite(g.pity4)) g.pity4 = 0;
  if (!Number.isFinite(g.total)) g.total = 0;
  if (!g.owned || typeof g.owned !== 'object') g.owned = {};
  let seed = Number.isFinite(seedOverride) ? seedOverride : g.seed;
  if (!seed) seed = (0x9e3779b9 ^ Math.imul((g.total || 0) + 1, 2654435761)) >>> 0;
  const rng = makeRng(seed);
  const n = Math.max(1, Math.floor(Number(count) || 1));
  const results = [];
  for (let i = 0; i < n; i++) {
    const rarity = rollRarity(g, rng);
    advancePity(g, rarity);
    if (rarity === 5) results.push({ rarity, type: 'thread', ...pick(FIVE_STAR_THREADS, rng) });
    else if (rarity === 4) results.push({ rarity, type: 'thread', ...pick(FOUR_STAR_THREADS, rng) });
    else results.push({ rarity, type: 'resource', ...pick(STAR_RESOURCE_CARDS, rng) });
  }
  // 十连保底：至少 1 个 4★ 或 5★（替换最后一抽，不额外增加抽数）
  if (n >= 10 && !results.some(r => r.rarity >= 4)) {
    const item = pick(FOUR_STAR_THREADS, rng);
    results[results.length - 1] = { rarity: 4, type: 'thread', ...item };
    g.pity4 = 0;
  }
  g.seed = rng.state();
  g.total += n;
  return results;
}
