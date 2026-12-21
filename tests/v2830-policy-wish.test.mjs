import test from 'node:test';
import assert from 'node:assert/strict';
import { S } from '../src/state.js';
import { policyMult, groupPolicyId, policyLv, nextPolicyInGroup, POLICY_GROUPS } from '../src/data/policies.js';
import { globalMult } from '../src/modules/economy.js';
import { faithDrainPerSec } from '../src/modules/religions.js';
const { BALANCE } = await import('../src/data/balance.js');
const researchUpgs = BALANCE.researchUpgs;

test('v2.8.30 政策链：选定 Lv.1 → 推进下一级（效果切换）→ 组内锁定', () => {
  const g = POLICY_GROUPS.find(x => x.id === 'faith');
  // v4.2.0：policyMult 对未解锁资源恒返回 1——本测试验「政策效果切换」，故先把信仰资源置为已解锁。
  S.religion = { unlocked: true };
  S.policies = {};
  S.policies.faith = { id: 'ascetic', lv: 1 };
  assert.equal(groupPolicyId('faith'), 'ascetic');
  assert.equal(policyLv('faith'), 1);
  assert.equal(nextPolicyInGroup('faith', 'ascetic').id, 'abundant');
  // 推进下一级
  S.policies.faith = { id: 'abundant', lv: 2 };
  assert.equal(groupPolicyId('faith'), 'abundant');
  assert.equal(policyLv('faith'), 2);
  // 效果切换：ascetic faith+30% → abundant faith-15%
  assert.equal(policyMult('faith'), 0.85);
  // 旧存档兼容（字符串 → lv 1）
  S.policies.faith = 'ascetic';
  assert.equal(groupPolicyId('faith'), 'ascetic');
  assert.equal(policyLv('faith'), 1);
});

test('v5.2.11 神权协议（line_faith）下线：信仰消耗不再有 line_faith 硬编码 ×2', () => {
  // 旧档一律迁回 default，玩家无法再进入 line_faith；消费层的线专属硬编码已移除。
  S.religion = { unlocked: true, temple: 1, branch: 'sun', sun: true };
  S.faith = 100;
  S.storyline = 'default';
  const f1 = faithDrainPerSec();
  S.storyline = 'line_faith'; // 造一个已下线的历史状态：消费层不应再区分
  const f2 = faithDrainPerSec();
  S.storyline = 'default';
  assert.ok(Math.abs(f2 - f1) < 1e-9, `line_faith 信仰消耗不应再有 ×2（${f1} → ${f2}）`);
});

test('v3.0.3 研究升级：许愿池已移入设施；v5.0 薪酬协商已删除', () => {
  // v5.0 反馈：删除全部薪资减免来源——薪酬协商不再存在于 researchUpgs
  const wage = researchUpgs.find(x => x.id === 'rp_wage');
  assert.equal(wage, undefined, '薪酬协商已删除（薪资不再可减免）');
  // v3.0.3：wish_well 从 researchUpgs 移入 BALANCE.buildings（通用设施）
  const wish = researchUpgs.find(x => x.id === 'wish_well');
  assert.equal(wish, undefined, '许愿池不在 researchUpgs（已移入设施）');
  assert.ok(BALANCE.buildings.wish_well, '许愿池在 BALANCE.buildings.wish_well');
  assert.equal(BALANCE.buildings.wish_well.name, '许愿池');
});
