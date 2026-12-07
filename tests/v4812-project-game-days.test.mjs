// v4.8.12 反馈：任务按整数游戏天计时 + 任务分级（普通 4 级 / 惩罚 2 级）。
//   · 1 游戏天 = MS_PER_DAY = 10 分钟现实时间。
//   · 普通任务最短 2 天、最长 30 天（超长任务）；惩罚任务最短 2 天、最长 6 天。
//   · 等级越高奖励倍率越大、卡框颜色不同；惩罚任务产出减益（轻度 0.85 / 重度 0.70）。
//   · 倒计时最后 1 天转黄、最后半天转红。
//   · 新手任务 6~48 个整数游戏天；刷新冷却 2 游戏天 + 0.5% 概率。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'fs';

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, clear() {} };
globalThis.document = { getElementById: () => null, createElement: () => ({ style: {}, classList: { add() {}, remove() {} } }), body: { classList: { add() {}, remove() {} } }, addEventListener() {}, querySelectorAll: () => [] };
globalThis.window = { addEventListener() {} };
globalThis.performance = globalThis.performance || { now: () => Date.now() };
globalThis.requestAnimationFrame = () => 0;

const { S, defaultState } = await import('../src/state.js');
const { spawnProject } = await import('../src/modules/projects.js');
const { PROJECT_SPAWN_COOLDOWN, PROJECT_TIERS, PROJECT_PENALTY_TIERS, PROJECT_PENALTY_CHANCE } = await import('../src/data/projects.js');
const { MS_PER_DAY } = await import('../src/core/time.js');

const projSrc = readFileSync(new URL('../src/modules/projects.js', import.meta.url), 'utf8');
const mainSrc = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');

// 受控随机：按序列喂 Math.random，用完回落 0（避免调用方多摇随机数时 undefined）。
function withRand(seq, fn) {
  const orig = Math.random;
  let i = 0;
  Math.random = () => (i < seq.length ? seq[i++] : 0);
  try { return fn(); } finally { Math.random = orig; }
}
function resetState(extra = {}) {
  Object.assign(S, defaultState(), { _clickTutorialDone: true, projects: [], resDiscovered: { ep: true } }, extra);
}
function spawnWith(seq, opts = { fresh: true }) {
  return withRand(seq, () => spawnProject(opts));
}
const daysOf = p => Math.round((p.deadline - Date.now()) / MS_PER_DAY);

test('T1 任务等级配置：普通 4 级（2~30 天）/ 惩罚 2 级（0.85 / 0.70）', () => {
  assert.equal(PROJECT_TIERS.length, 4, '普通任务 4 个等级');
  assert.deepEqual(PROJECT_TIERS.map(t => t.id), [1, 2, 3, 4]);
  assert.deepEqual(PROJECT_TIERS.map(t => t.days[0]), [2, 4, 8, 15], '最短 2 天，允许超长任务');
  assert.equal(Math.max(...PROJECT_TIERS.map(t => t.days[1])), 30, '最长 30 天');
  for (const t of PROJECT_TIERS) {
    assert.ok(t.days[0] >= 2, '普通任务最短 2 游戏天');
    assert.ok(t.rewardMult > 0, '等级奖励倍率');
    assert.match(t.color, /^#[0-9a-f]{6}$/i, '卡框颜色');
  }
  assert.ok(PROJECT_TIERS[3].rewardMult > PROJECT_TIERS[0].rewardMult, '等级越高奖励越高');
  assert.equal(new Set(PROJECT_TIERS.map(t => t.color)).size, 4, '每级卡框颜色不同');

  assert.equal(PROJECT_PENALTY_TIERS.length, 2, '惩罚任务分为 2 级');
  assert.deepEqual(PROJECT_PENALTY_TIERS.map(t => t.buffMult), [0.85, 0.70]);
  assert.deepEqual(PROJECT_PENALTY_TIERS.map(t => t.days[0]), [2, 4]);
  assert.ok(PROJECT_PENALTY_CHANCE > 0 && PROJECT_PENALTY_CHANCE < 1);

  assert.match(projSrc, /pickWeightedTier\(PROJECT_PENALTY_TIERS\)/, '惩罚任务按等级权重抽取');
  assert.match(projSrc, /pickWeightedTier\(PROJECT_TIERS\)/, '普通任务按等级权重抽取');
  assert.ok(!/const durationMs = \(1 \+ Math\.floor\(Math\.random\(\) \* 3\)\) \* MS_PER_DAY;/.test(projSrc), '不再固定 1~3 天');
  assert.match(projSrc, /const duration = \(6 \+ Math\.floor\(Math\.random\(\) \* 43\)\) \* MS_PER_DAY;/, '新手任务仍为 6~48 天');
});

test('T2 实际生成为整数游戏天：最短 2 天 / 最长 30 天（受控随机）', () => {
  // 随机序：①抽资源 ②惩罚判定 ③抽等级 ④抽天数 ⑤奖励掷骰
  resetState();
  assert.equal(spawnWith([0, 0.5, 0, 0, 0.1]), true);
  let p = S.projects[0];
  assert.equal(daysOf(p), 2, '0 随机 → 普通 1 级最短 2 天');
  assert.equal(p.tier, 1);
  assert.equal(p.tierName, '普通');
  assert.equal(p.tierColor, PROJECT_TIERS[0].color);

  resetState();
  assert.equal(spawnWith([0, 0.5, 0.999, 0.999, 0.1]), true);
  p = S.projects[0];
  assert.equal(daysOf(p), 30, '高随机 → 史诗级最长 30 天（超长任务）');
  assert.equal(p.tier, 4);
  assert.equal(p.tierName, '史诗');
  assert.equal(p.tierColor, PROJECT_TIERS[3].color);

  resetState();
  assert.equal(spawnWith([0, 0.5, 0, 0.5, 0.1]), true);
  assert.equal(daysOf(S.projects[0]), 3, '一级天数区间 2~3 天');
});

test('T3 惩罚任务：2 级、立即生效 debuff、卡框黄/红', () => {
  resetState();
  assert.equal(spawnWith([0, 0.01, 0, 0]), true, '惩罚判定命中');
  let p = S.projects[0];
  assert.equal(p.penalty, true);
  assert.equal(p.tier, 1);
  assert.equal(p.tierName, '轻度惩罚');
  assert.equal(p.tierColor, PROJECT_PENALTY_TIERS[0].color);
  assert.equal(p.reward.kind, 'debuff');
  assert.equal(p.reward.buffMult, 0.85);
  assert.equal(S.buffMult, 0.85, '失去产出减益立即生效');
  assert.ok(Math.abs(S.buffUntil - p.deadline) < 3000, '减益持续到任务截止');

  resetState();
  assert.equal(spawnWith([0, 0.01, 0.999, 0]), true);
  p = S.projects[0];
  assert.equal(p.tier, 2, '高权重随机 → 重度惩罚');
  assert.equal(p.tierName, '重度惩罚');
  assert.equal(p.reward.buffMult, 0.70);
});

test('T4 等级奖励倍率：史诗 EP 奖励 = 普通 ×3.6（同随机）', () => {
  resetState();
  assert.equal(spawnWith([0, 0.5, 0, 0, 0.1]), true);
  const normal = S.projects[0].reward;
  assert.equal(normal.kind, 'ep');
  resetState();
  assert.equal(spawnWith([0, 0.5, 0.999, 0, 0.1]), true);
  const epic = S.projects[0].reward;
  assert.equal(epic.kind, 'ep');
  const ratio = epic.amount / normal.amount;
  assert.ok(Math.abs(ratio - 3.6) < 1e-6, `奖励应随等级 ×3.6，实际 ${ratio}`);
  assert.match(projSrc, /amt \*= projRewardMult\(\) \* mult;/, 'EP 奖励按等级倍率放大');
  assert.match(projSrc, /dur: 300 \* tierId/, 'buff 等级越高持续越久');
});

test('T5 任务版倒计时：最后 1 天黄色、最后半天红色', () => {
  assert.match(mainSrc, /function projectTimeColor\(msLeft\)/);
  assert.match(mainSrc, /msLeft <= 0\.5 \* MS_PER_DAY\) return 'var\(--bad\)'/, '半天内红色');
  assert.match(mainSrc, /msLeft <= MS_PER_DAY\) return 'var\(--warn\)'/, '1 天内黄色');
  assert.match(mainSrc, /deadline-left[^\n]*\$\{projectTimeColor\(leftMs\)\}/, '进行中倒计时按剩余时间着色');
  assert.match(mainSrc, /pend-left[^\n]*\$\{projectTimeColor\(leftMs\)\}/, '领取有效期按剩余时间着色');
  assert.match(mainSrc, /leftEl\.style\.color = projectTimeColor\(leftMs\)/, '每秒刷新颜色');
  assert.match(mainSrc, /function fmtGameDays\(msLeft\)/);
  assert.match(mainSrc, /Math\.ceil\(Math\.max\(0, msLeft\) \/ MS_PER_DAY\)/, '向上取整到整数天');
  assert.ok(!/fmtTime\(Math\.max\(0, Math\.ceil\(\(p\.deadline/.test(mainSrc), '任务倒计时不再走 fmtTime');
});

test('T6 任务卡片：只用卡框颜色区分等级，不标注任务类型', () => {
  assert.match(mainSrc, /const tierColor = p\.tierColor \|\| ''/, '读取等级颜色');
  assert.match(mainSrc, /if \(tierColor\) div\.style\.borderColor = tierColor;/, '卡框颜色');
  assert.ok(!/tierTag/.test(mainSrc), '不渲染等级角标');
  assert.ok(!/p\.tierName/.test(mainSrc), '不在卡片上标注任务等级/类型名称');
});

test('T7 刷新频率降低：冷却 2 游戏天 + 0.5% 概率', () => {
  assert.equal(PROJECT_SPAWN_COOLDOWN, 2 * MS_PER_DAY);
  assert.match(projSrc, /now - lastSpawnAt > PROJECT_SPAWN_COOLDOWN && Math\.random\(\) < 0\.005/);
  assert.ok(!/Math\.random\(\) < 0\.01\)/.test(projSrc), '不再使用旧 1% 概率');
});
