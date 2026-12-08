// 5.3 晋升层：记忆碎片 / 拾取记忆 / Rank 与 PP 协议不叠加。
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MEMORY_SHARD_CAP, memoryShardsOf, climaxCountOf, retainedFacilityLevels,
  openMemoryPick, pickMemory, settleMemoryPick, memoryEntryDiscount, memorySlotBonus, memoryPickActive,
  PICK_MEMORY,
} from '../src/data/prestigeRewards.js';
import { rankOf, rankBonus, rankPassivePoints, chooseProtocol, protocolEffects, RANK_MAX } from '../src/core/meta.js';
import { MS_PER_DAY } from '../src/core/time.js';

test('记忆碎片 = 2×高潮 + 设施等级/10，封顶 12', () => {
  assert.equal(memoryShardsOf({ climaxes: 0, facilityLevels: 0 }), 0);
  assert.equal(memoryShardsOf({ climaxes: 2, facilityLevels: 25 }), 6);
  assert.equal(memoryShardsOf({ climaxes: 10, facilityLevels: 999 }), MEMORY_SHARD_CAP);
  const st = {
    riftsSealed: 1, pets: { a: { lv: 5 } }, religion: { unlocked: true, temple: 3 },
    expeditionsDone: 1, mirror: { merit: 10 }, delve: { depth: 1 },
    colonies: { moon: 1 }, riftUpgrades: { a: 2 },
  };
  assert.equal(climaxCountOf(st), 6);
  assert.ok(retainedFacilityLevels(st) >= 10);
});

test('拾取记忆：2 碎片/次、最多 3 次；窗口结束后按 2 PP/枚折算', () => {
  const st = { memoryShards: 8, prestigePoints: 0, runStartedAt: 1000 };
  openMemoryPick(st, () => 0);
  assert.equal(st.memoryPick.choices.length, 3);
  assert.equal(new Set(st.memoryPick.choices).size, 3, '残片不重复');
  assert.equal(pickMemory(st, 'anchor', 'pets').ok, true);
  assert.equal(st.memoryShards, 6);
  assert.equal(memoryEntryDiscount(st, 'pets'), 0.4);
  assert.equal(pickMemory(st, 'throughput', 'star').ok, true);
  assert.equal(memorySlotBonus(st, 'star'), 1);
  assert.equal(pickMemory(st, 'path', 'abyss').ok, true);
  assert.equal(pickMemory(st, 'starter', 'pets').ok, false, '超过 3 次被拒');
  const left = settleMemoryPick(st);
  assert.equal(left, 2);
  assert.equal(st.prestigePoints, 2 * PICK_MEMORY.fallbackPpPerShard);
  assert.equal(settleMemoryPick(st), 0, '重复结算不重复发 PP');
});

test('拾取窗口只有 3 个游戏天', () => {
  const st = { memoryShards: 2, runStartedAt: 0 };
  openMemoryPick(st, () => 0);
  st.memoryPick.openedAt = 1000;
  assert.equal(memoryPickActive(st, 1000 + 2 * MS_PER_DAY), true);
  assert.equal(memoryPickActive(st, 1000 + 4 * MS_PER_DAY), false, '超过 3 天窗口关闭');
  assert.ok(PICK_MEMORY.windowDays === 3);
});

test('Rank 一章一级、封顶 18；被动只随职级', () => {
  assert.equal(rankOf({ chapter: 1, prestige: 0 }), 1);
  assert.equal(rankOf({ chapter: 12, prestige: 0 }), 12);
  assert.equal(rankOf({ chapter: 18, prestige: 999 }), RANK_MAX);
  assert.equal(rankPassivePoints(1), 0);
  assert.equal(rankPassivePoints(9), 16);
  assert.ok(rankBonus(12).gameplaySlots >= rankBonus(1).gameplaySlots);
});

test('PP 开局协议只能选 1 个：换协议不叠加，同协议升档补差价', () => {
  const st = { chapter: 12, prestigePoints: 20, ep: 0, ppProtocol: null };
  assert.equal(chooseProtocol(st, 'fast', 1).ok, true);
  assert.equal(st.prestigePoints, 18);
  assert.equal(protocolEffects(st).startEp, 500);
  assert.equal(chooseProtocol(st, 'research', 1).ok, true, '换协议直接替换');
  assert.equal(st.ppProtocol.id, 'research');
  assert.equal(protocolEffects(st).gameplayMult.abyss, undefined, '旧协议效果不再存在');
  assert.equal(st.prestigePoints, 16);
  assert.equal(chooseProtocol(st, 'research', 2).ok, true, '升档只补 2 PP');
  assert.equal(st.prestigePoints, 14);
  assert.equal(protocolEffects(st).rpMult, 1.3);
});
