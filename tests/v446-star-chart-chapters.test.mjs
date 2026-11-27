// v4.4.6：星图按章节渐次开放（用户反馈：ch4 解锁星图，但星图玩法延续 4 章，
//   ch4 只开约 20%）。Locked 星系既不渲染、也不能通过 launchExpedition 绕过 UI 直接派出。
import test from 'node:test';
import assert from 'node:assert/strict';

import { GALAXIES, galaxyUnlocked, galaxyDur, launchExpedition } from '../src/modules/expedition.js';
import { SEC_PER_DAY } from '../src/core/time.js';
import { S } from '../src/state.js';

const idsAt = (ch) => {
  S.chapter = String(ch);
  return GALAXIES.filter(galaxyUnlocked).map(g => g.id);
};

test('v4.4.6 星图分章：ch4 只开 1/6（≈20%），ch5/6/7 逐章递增到全开', () => {
  const ch3 = idsAt(3);
  assert.deepEqual(ch3, [], '第 3 章星图尚未解锁');

  const ch4 = idsAt(4);
  assert.deepEqual(ch4, ['moon'], '第 4 章只开月球基地');
  assert.ok(ch4.length / GALAXIES.length <= 0.2, 'ch4 开放比例不超过 20%');

  const ch5 = idsAt(5);
  assert.deepEqual(ch5, ['moon', 'mars', 'jupiter']);
  const ch6 = idsAt(6);
  assert.deepEqual(ch6, ['moon', 'mars', 'jupiter', 'centauri', 'edge']);
  const ch7 = idsAt(7);
  assert.equal(ch7.length, GALAXIES.length, '第 7 章星图全开');
});

test('v4.4.6 星图分章：解锁集合随章节单调只增不减', () => {
  let prev = [];
  for (const ch of [3, 4, 5, 6, 7]) {
    const cur = idsAt(ch);
    for (const id of prev) assert.ok(cur.includes(id), `ch${ch} 不应收回 ${id}`);
    prev = cur;
  }
});

test('v4.4.6 未解锁星域不能通过 launchExpedition 绕过 UI 派出', () => {
  S.chapter = '4';
  S.expeditions = [];
  // 先让星图本身可玩（PT/RP 锚点 + 第 4 章门禁 + 深空科技），才能验证「章节锁」这一层
  S.tech = { ...(S.tech || {}), deep_space: true };
  S.upgrades = { ...(S.upgrades || {}), rp_vault: 1, pt_vault: 1 }; // RP/PT 锚点走升级件，不是 resDiscovered
  const r = launchExpedition('mars');
  assert.equal(r.ok, false);
  assert.match(String(r.reason || ''), /第 5 章/, '拒绝原因要指出解锁章节');
  assert.equal((S.expeditions || []).length, 0, '失败不应入队');
});

test('v4.4.6 远征时长与游戏时钟同源（1 游戏天 = 10 分钟，不是 24 小时）', () => {
  const moon = GALAXIES.find(g => g.id === 'moon');
  assert.equal(galaxyDur(moon), moon.durDays * SEC_PER_DAY);
  assert.equal(galaxyDur(moon), 600, '月球 1 天 = 600s');
});
