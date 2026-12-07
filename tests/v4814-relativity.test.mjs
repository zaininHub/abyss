// v4.8.14 相对论论文链：
//   6 篇爱因斯坦论文按顺序学习；全部学完才掌握跃迁；
//   v4.8.15：论文消耗 CPS + 累计远征次数，不再消耗 RP；
//   未掌握前研究点「跃迁理论」不摆出；旧档（有跃迁理论等级/用过跃迁）自动继承掌握。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

global.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, clear() {} };
global.window = { addEventListener() {} };

const { S } = await import('../src/state.js');
const R = await import('../src/data/relativity.js');
const E = await import('../src/modules/expedition.js');
const { BALANCE } = await import('../src/data/balance.js');
const { researchResourceUnlocked } = await import('../src/modules/shop.js');

function setup(extra = {}) {
  Object.assign(S, {
    chapter: '4', tech: { deep_space: true }, upgrades: { rp_vault: 1, pt_vault: 1 },
    ep: 1e9, rp: 1e9, pt: 1e5, es: 0, faith: 0, prestige: 1,
    expeditions: [], expeditionsDone: 0, galaxyDone: {}, colonies: {},
    starCps: 0, starRes: {}, jumpUses: 0, fuelMode: false, rpTheories: {},
  }, extra);
  S.starchart = extra.starchart === undefined ? { day: 0, fuelUnlocked: false } : extra.starchart;
}
const RP_JUMP = BALANCE.researchUpgs.find(u => u.id === 'rp_jump');

test('v4.8.14 论文链为 6 篇；初始未掌握，跃迁不可用', () => {
  setup();
  assert.equal(R.RELATIVITY_PAPERS.length, 6);
  assert.equal(E.warpMastered(), false);
  assert.equal(R.nextRelativityPaper(S).id, 'rel_light', '下一篇应为光量子');
  const r = E.warpExpedition(0);
  assert.equal(r.ok, false);
  assert.match(r.reason, /尚未掌握跃迁/);
});

test('v4.8.15 论文按顺序学习，消耗 CPS 与累计远征次数', () => {
  setup({ starCps: 1000, expeditionsDone: 50 });
  const rpBefore = S.rp;
  assert.equal(E.jumpMult(), 1);
  assert.equal(E.buyRelativityPaper('rel_brownian').ok, false, '不能跳过第一篇');
  const r = E.buyRelativityPaper('rel_light');
  assert.equal(r.ok, true);
  assert.ok(S.starCps < 1000, '扣除 CPS');
  assert.equal(S.rp, rpBefore, '不再消耗 RP');
  assert.equal(R.relPaperLearned(S, 'rel_light'), true);
  assert.ok(Math.abs(E.jumpMult() - 1.03) < 1e-9, '光量子论文提供 +3% 航行效率');
  assert.equal(R.nextRelativityPaper(S).id, 'rel_brownian');
});

test('v4.8.15 CPS 或累计远征不足时不能研读论文', () => {
  setup({ starCps: 1000, expeditionsDone: 1 });
  let r = E.buyRelativityPaper('rel_light');
  assert.equal(r.ok, false);
  assert.match(r.reason, /累计远征不足/);
  setup({ starCps: 1, expeditionsDone: 50 });
  r = E.buyRelativityPaper('rel_light');
  assert.equal(r.ok, false);
  assert.match(r.reason, /CPS 不足/);
});

test('v4.8.14 全部学完才掌握跃迁；之后「跃迁理论」研究项才可见', () => {
  setup({ starCps: 10000, expeditionsDone: 100 });
  assert.equal(researchResourceUnlocked(RP_JUMP, S), false, '未掌握时跃迁理论不摆出');
  for (const p of R.RELATIVITY_PAPERS) {
    assert.equal(E.buyRelativityPaper(p.id).ok, true, `应可学习 ${p.id}`);
  }
  assert.equal(E.warpMastered(), true);
  assert.ok(Math.abs(E.jumpMult() - 1.30) < 1e-9, '六篇论文合计 +30% 效率');
  assert.equal(researchResourceUnlocked(RP_JUMP, S), true, '掌握后跃迁理论可见');
});

test('v4.8.14 质能等价论文降低跃迁燃料消耗', () => {
  setup({ starCps: 1000, expeditionsDone: 100 });
  const g = E.GALAXIES[0];
  const before = E.warpCost(g);
  E.buyRelativityPaper('rel_light');
  E.buyRelativityPaper('rel_brownian');
  E.buyRelativityPaper('rel_sr');
  const afterSR = E.warpCost(g);
  assert.equal(afterSR, before, '前三篇不减燃料');
  E.buyRelativityPaper('rel_emc2');
  assert.ok(E.warpCost(g) < afterSR, '质能等价后跃迁燃料下降');
});

test('v4.8.14 旧档：已有跃迁理论等级自动继承掌握，但不白送论文加成', () => {
  setup({ rpTheories: { rp_jump: 4 } });
  assert.equal(E.warpMastered(), true, '旧档继承掌握');
  assert.equal(researchResourceUnlocked(RP_JUMP, S), true, '跃迁理论卡照常可见');
  assert.ok(Math.abs(E.jumpMult() - 1.24) < 1e-9, '只吃 rp_jump 等级，不额外送 30%');
  assert.equal(R.relativityLearnedCount(S), 0, '论文进度仍从 0 开始，可继续研读拿加成');
});

test('v4.8.14 星图面板包含相对论研究区块', () => {
  const src = readFileSync(new URL('../src/modules/expedition.js', import.meta.url), 'utf8');
  assert.ok(src.includes('相对论研究'), '应有相对论研究标题');
  assert.ok(src.includes('data-rel-paper'), '应有论文购买入口');
  assert.ok(src.includes('warpMastered'), '跃迁入口应受掌握状态门控');
});
