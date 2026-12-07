// v4.8.12：星图逐站解锁（用户反馈：刚接入星图只能去月球；没有资源玩不了的星域放到后面）。
//   解锁 = 章节门槛 ∧ 上一站已完成远征（GALAXIES 顺序即推进顺序）。
//   Locked 星系既不渲染、也不能通过 launchExpedition 绕过 UI 直接派出。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'fs';

import { GALAXIES, galaxyUnlocked, galaxyUnlockReason, galaxyDur, launchExpedition } from '../src/modules/expedition.js';
import { cosmosResUnlocked } from '../src/modules/cosmos.js';
import { SEC_PER_DAY } from '../src/core/time.js';
import { S } from '../src/state.js';

const idsAt = (ch, done = {}) => {
  S.chapter = String(ch);
  S.galaxyDone = done;
  return GALAXIES.filter(galaxyUnlocked).map(g => g.id);
};

test('v4.8.12 逐站：ch4 只有月球；章节不会一次放出多站', () => {
  assert.deepEqual(idsAt(3), [], '第 3 章星图尚未解锁');
  assert.deepEqual(idsAt(4), ['moon'], '第 4 章只开月球基地');
  assert.deepEqual(idsAt(4, { moon: 1 }), ['moon'], '月球完成后 ch4 仍只有月球（火星需 ch5）');
  assert.deepEqual(idsAt(5), ['moon'], 'ch5 未完成月球时仍只开放月球');
  assert.deepEqual(idsAt(5, { moon: 1 }), ['moon', 'mars'], '完成月球后才露出火星');
  assert.deepEqual(idsAt(5, { moon: 1, mars: 1 }), ['moon', 'mars', 'jupiter'], '完成火星后才露出木星');
});

test('v4.8.12 逐站：完成上一站才继续向后开放', () => {
  assert.deepEqual(idsAt(6, { moon: 1, mars: 1, jupiter: 1 }), ['moon', 'mars', 'jupiter', 'centauri']);
  assert.deepEqual(idsAt(6, { moon: 1, mars: 1, jupiter: 1, centauri: 1 }), ['moon', 'mars', 'jupiter', 'centauri', 'edge']);
  assert.deepEqual(idsAt(7, { moon: 1, mars: 1, jupiter: 1, centauri: 1, edge: 1 }), ['moon', 'mars', 'jupiter', 'centauri', 'edge', 'andromeda']);
  assert.equal(idsAt(7, { moon: 1, mars: 1, jupiter: 1, centauri: 1, edge: 1 }).length, GALAXIES.length, '第 7 章完成上一站后全开');
});

test('v4.8.12 未解锁星域不能通过 launchExpedition 绕过 UI 派出', () => {
  S.chapter = '5';
  S.expeditions = [];
  S.galaxyDone = {}; // 月球还没打过
  // 先让星图本身可玩（PT/RP 锚点 + 第 4 章门禁 + 深空科技），才能验证「逐站锁」这一层
  S.tech = { ...(S.tech || {}), deep_space: true };
  S.upgrades = { ...(S.upgrades || {}), rp_vault: 1, pt_vault: 1 }; // RP/PT 锚点走升级件，不是 resDiscovered

  const mars = GALAXIES.find(g => g.id === 'mars');
  const r1 = launchExpedition('mars');
  assert.equal(r1.ok, false);
  assert.match(String(r1.reason || ''), /月球基地/, '未完成上一站要指出前置');
  assert.equal(galaxyUnlockReason(mars), '需先完成「月球基地」远征');
  assert.equal((S.expeditions || []).length, 0, '失败不应入队');

  S.chapter = '4';
  const moon = GALAXIES.find(g => g.id === 'moon');
  assert.match(galaxyUnlockReason(GALAXIES.find(g => g.id === 'mars')), /第 5 章/, '章节不足时优先提示章节');
  assert.equal(galaxyUnlocked(moon), true);
});

test('v4.4.6 远征时长与游戏时钟同源（1 游戏天 = 10 分钟，不是 24 小时）', () => {
  const moon = GALAXIES.find(g => g.id === 'moon');
  assert.equal(galaxyDur(moon), moon.durDays * SEC_PER_DAY);
  assert.equal(galaxyDur(moon), 600, '月球 1 天 = 600s');
});

test('v4.8.12 星图不再用当前 CPS 余额当解锁门槛（避免花掉 CPS 后星域消失）', () => {
  const src = readFileSync(new URL('../src/modules/expedition.js', import.meta.url), 'utf8');
  const wiki = readFileSync(new URL('../src/data/wiki.js', import.meta.url), 'utf8');
  assert.ok(!/cpsReq/.test(src), '不再保留 CPS 解锁阈值字段');
  assert.ok(!/cps < g\.cpsReq/.test(src), '渲染不再按当前 CPS 隐藏目的地');
  assert.ok(!/cpsReq/.test(wiki), 'Wiki 不再宣传 CPS 阈值');
});

test('v4.8.12 宇宙工程按目标资源渐次露出', () => {
  Object.assign(S, {
    upgrades: { rp_vault: 1, pt_vault: 1, scooter: 1 },
    religion: {}, delve: {}, riftEmber: 0, _riftSeen: false, vs: 0,
  });
  assert.equal(cosmosResUnlocked('rp'), true, 'RP 在星图解锁时已具备');
  assert.equal(cosmosResUnlocked('pt'), true, 'PT 锚点随星图开启');
  assert.equal(cosmosResUnlocked('dm'), true, '有载具才显示 DM 工程');
  assert.equal(cosmosResUnlocked('faith'), false, '未开宗教不显示 FP 工程');
  assert.equal(cosmosResUnlocked('ember'), false, '未见裂隙不显示余烬工程');
  assert.equal(cosmosResUnlocked('vs'), false, '未开深潜不显示 VS 工程');
  S.religion = { unlocked: true }; S.delve = { unlocked: true }; S._riftSeen = true;
  assert.equal(cosmosResUnlocked('faith'), true);
  assert.equal(cosmosResUnlocked('ember'), true);
  assert.equal(cosmosResUnlocked('vs'), true);
});
