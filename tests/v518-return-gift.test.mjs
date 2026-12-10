// v5.1.8 回归礼包：离线结算从「可购买的连续效率」改为「一次性礼包」。
// 锁三件事：
//   ① 档位按游戏天切（1 / 24 / 48 游戏天），边界与离线上限（8 小时 = 48 游戏天）对齐；
//   ② 发放走游戏时钟（gameNow），不进绝对时钟清单，暂停会话里自然冻结；
//   ③ 旧「离线升级」整条下线，源码里不得再出现购买/渲染入口。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

if (!globalThis.localStorage) {
  globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
}

const { defaultState, S } = await import('../src/state.js');
const { offlineGameDays, returnGiftOf, grantReturnGift, returnGiftActive, returnGiftLeftDays, RETURN_GIFT_TIERS } = await import('../src/core/returnGift.js');
const { SEC_PER_DAY, MS_PER_DAY, gameNow } = await import('../src/core/time.js');
const { computeCps, multBreakdown, offlineCap } = await import('../src/modules/economy.js');
const { ABSOLUTE_CLOCK_PATHS, COMPAT_KEYS, NESTED_DEFAULT_KEYS, RUN_RESET_KEYS } = await import('../src/core/stateSchema.js');

function seed(over = {}) {
  const fresh = defaultState();
  for (const k of Object.keys(fresh)) delete S[k];
  Object.assign(S, fresh, over);
}

test('离线真实秒 → 折算游戏天：1 游戏天 = 600 秒', () => {
  assert.equal(offlineGameDays(0), 0);
  assert.equal(offlineGameDays(SEC_PER_DAY), 1);
  assert.equal(offlineGameDays(8 * 3600), 48, '8 小时 = 48 游戏天');
  assert.equal(offlineGameDays(-100), 0);
});

test('档位边界：1 / 24 / 48 游戏天，不足 1 天无礼包', () => {
  assert.equal(returnGiftOf(SEC_PER_DAY - 1), null, '不足 1 游戏天不发礼包');
  const t1 = returnGiftOf(SEC_PER_DAY);
  assert.equal(t1.mult, 1.3); assert.equal(t1.days, 1);

  assert.equal(returnGiftOf(24 * SEC_PER_DAY - 1).mult, 1.3, '23 游戏天仍是低档');
  const t2 = returnGiftOf(24 * SEC_PER_DAY);
  assert.equal(t2.mult, 1.6); assert.equal(t2.days, 3);

  const t3 = returnGiftOf(48 * SEC_PER_DAY);
  assert.equal(t3.mult, 2.0); assert.equal(t3.days, 5, 'v5.1.9：加成持续上限 5 游戏天');
  const t3b = returnGiftOf(30 * 86400);
  assert.equal(t3b.mult, 2.0, '远超上限也只给最高档，不叠加');

  assert.deepEqual(RETURN_GIFT_TIERS.map(t => t.minDays), [48, 24, 1], '档位从高到低匹配');
});

test('v5.1.9：加成持续时长上限 5 游戏天（超长离线也不延长）', () => {
  for (const t of RETURN_GIFT_TIERS) {
    assert.ok(t.days <= 5, `${t.minDays} 游戏天档的持续 ${t.days} 天不得超过 5 天上限`);
  }
  assert.equal(RETURN_GIFT_TIERS[0].days, 5, '最高档 = 5 游戏天');
  assert.equal(returnGiftOf(30 * 86400).days, 5, '离线 30 天（远超 8 小时上限）仍是 5 天');
  const tierLines = RETURN_GIFT_TIERS.map(t => `${t.minDays} 游戏天 · ×${t.mult.toFixed(1)} · 持续 ${t.days} 天`);
  assert.deepEqual(tierLines, ['48 游戏天 · ×2.0 · 持续 5 天', '24 游戏天 · ×1.6 · 持续 3 天', '1 游戏天 · ×1.3 · 持续 1 天'], '面板档位表文案');
});

test('发放：写游戏时钟；已有更强礼包不被短离线冲掉', () => {
  seed({ gameMs: 1e12 });
  const now = gameNow(S);
  assert.equal(grantReturnGift(S, returnGiftOf(48 * SEC_PER_DAY), now), true);
  assert.equal(S.returnGift.mult, 2.0);
  assert.equal(S.returnGift.until, now + 5 * MS_PER_DAY);

  // 短离线（低档）不应把高档礼包顶掉
  const mid = now + MS_PER_DAY;
  assert.equal(grantReturnGift(S, returnGiftOf(2 * SEC_PER_DAY), mid), false);
  assert.equal(S.returnGift.mult, 2.0, '保持更高档');

  // 更强礼包可以覆盖
  const later = now + 7 * MS_PER_DAY; // 上一个礼包已过期
  assert.equal(grantReturnGift(S, returnGiftOf(48 * SEC_PER_DAY), later), true);
  assert.equal(S.returnGift.until, later + 5 * MS_PER_DAY);
});

test('生效判定与剩余天数走游戏时钟', () => {
  seed({ gameMs: 1e12 });
  const now = gameNow(S);
  grantReturnGift(S, returnGiftOf(24 * SEC_PER_DAY), now);
  assert.equal(returnGiftActive(S, now), true);
  assert.equal(returnGiftLeftDays(S, now), 3);
  assert.equal(returnGiftActive(S, now + 3 * MS_PER_DAY), false, '到期即失效');
  assert.equal(returnGiftLeftDays(S, now + 3 * MS_PER_DAY), 0);
});

test('computeCps 接入礼包乘区，并出现在加成明细里', () => {
  seed({ upgrades: { scribble: 10 }, gameMs: 1e12 });
  const base = computeCps();
  assert.ok(base > 0, '种子应产出');
  const now = gameNow(S);
  grantReturnGift(S, returnGiftOf(48 * SEC_PER_DAY), now);
  const boosted = computeCps();
  assert.ok(boosted > base, `礼包应提升产出：${base} → ${boosted}`);
  assert.match(multBreakdown(S).join(' | '), /回归礼包 ×2\.00/);
  // 到期后回到基线
  S.gameMs = now + 7 * MS_PER_DAY;
  assert.ok(Math.abs(computeCps() - base) < 1e-6, '礼包到期产出回到基线');
});

test('状态登记：礼包走游戏时钟、旧档兜底、晋升清空', () => {
  const d = defaultState();
  assert.deepEqual(d.returnGift, { mult: 1, until: 0 });
  assert.ok(COMPAT_KEYS.includes('returnGift'), '旧档缺省补齐');
  assert.ok(NESTED_DEFAULT_KEYS.includes('returnGift'), '嵌套字段部分缺失也补齐');
  assert.ok(RUN_RESET_KEYS.includes('returnGift'), '晋升/轮回清空本局限时加成');
  assert.ok(!ABSOLUTE_CLOCK_PATHS.includes('returnGift.until'), 'gameNow 口径不得进绝对时钟清单');
});

test('运维守卫：离线升级数据与入口已整条移除', () => {
  assert.ok(!existsSync(new URL('../src/data/offlineUpgrades.js', import.meta.url)), '离线升级数据文件应删除');
  const shopSrc = readFileSync(new URL('../src/modules/shop.js', import.meta.url), 'utf8');
  const purchaseSrc = readFileSync(new URL('../src/modules/shopPurchase.js', import.meta.url), 'utf8');
  const offlineSrc = readFileSync(new URL('../src/modules/offline.js', import.meta.url), 'utf8');
  const mainSrc = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.ok(!shopSrc.includes('OFF_UPGRADES'), 'shop 不应再引用离线升级表');
  assert.ok(!shopSrc.includes('refreshOfflineAffordability'), '离线灰态刷新应移除');
  assert.ok(!/function buyOfflineUpgrade/.test(purchaseSrc), '购买函数应移除');
  assert.ok(!mainSrc.includes('renderOfflineUpgrades'), '渲染入口应移除');
  assert.ok(!offlineSrc.includes('offline-upg-list'), '面板挂载点应移除');
});

test('v5.1.11：离线面板整块下线（效率/折算上限/礼包档位表），暂停预览仍按游戏天', () => {
  const offlineSrc = readFileSync(new URL('../src/modules/offline.js', import.meta.url), 'utf8');
  const mainSrc = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(!offlineSrc.includes('renderOfflinePanel'), '面板渲染函数已移除');
  assert.ok(!offlineSrc.includes('当前离线效率'), '效率行已删除');
  assert.ok(!offlineSrc.includes('离线折算上限'), '折算上限行已删除');
  assert.ok(!offlineSrc.includes('回归礼包：产出'), '礼包档位表已删除');
  assert.ok(!mainSrc.includes('renderOfflinePanel'), 'main 不再调用面板渲染');
  assert.ok(!html.includes('offline-panel'), 'index.html 挂载点已删除');
  assert.ok(!html.includes('tab-offline'), 'index.html 包裹块已删除');
  const preview = mainSrc.slice(mainSrc.indexOf('function updatePausePreview'), mainSrc.indexOf('function settlePause'));
  assert.ok(!/分钟/.test(preview), '暂停预览不应出现分钟口径');
  assert.ok(!/fmtTime\(dt\)/.test(preview), '暂停时长不再用时分秒格式');
  assert.ok(preview.includes('回归礼包'), '预览里给出礼包档位');
  assert.equal(offlineCap() / SEC_PER_DAY, 48, '基线离线上限 = 48 游戏天');
});

test('v5.1.10：暂停弹框只留回归礼包（已暂停/预计收入/算法解释三行下线）', () => {
  const mainSrc = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const preview = mainSrc.slice(mainSrc.indexOf('function updatePausePreview'), mainSrc.indexOf('function settlePause'));
  for (const gone of ['已暂停', '预计离线收入', '按离线效率', '模拟离线']) {
    assert.ok(!preview.includes(gone), `暂停预览不得再出现「${gone}」`);
  }
  assert.ok(preview.includes('回归礼包'), '预览仍给礼包档位');
  assert.match(html, /id="pause-modal-title"[^>]*>系统暂停</, '标题只写「系统暂停」');
  assert.ok(!html.includes('模拟离线'), 'index.html 不再出现「模拟离线」（含注释）');
  assert.ok(!mainSrc.includes('模拟离线'), '源码不再出现「模拟离线」');
});
