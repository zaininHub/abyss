// v4.8.14 相对论论文链：
//   6 篇爱因斯坦论文按顺序学习；学满 3 篇即掌握跃迁，后三篇继续提供跃迁加成；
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
const { SEC_PER_DAY } = await import('../src/core/time.js');

// v5.1.0-alpha：研读改为「付 CPS 起研 + 按在线游戏天推进」，测试用推进天数来结题。
function finishPaper(id, extraDays = 0.05) {
  const p = R.RELATIVITY_PAPERS.find(x => x.id === id);
  E.tickExpeditions((Number(p.days) + extraDays) * SEC_PER_DAY);
}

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
  assert.match(r.reason, /尚未完成相对论/);
});

test('v5.4.4 相对论研读到 3/6 即掌握跃迁，后三篇仍可继续研读', () => {
  setup({ starCps: 100000, expeditionsDone: 100 });
  for (const id of ['rel_light', 'rel_brownian']) {
    assert.equal(E.buyRelativityPaper(id).ok, true, `应可起研 ${id}`);
    finishPaper(id);
  }
  assert.equal(E.warpMastered(), false, '2/6 尚未掌握跃迁');
  assert.equal(E.buyRelativityPaper('rel_sr').ok, true, '第三篇可研读');
  finishPaper('rel_sr');
  assert.equal(R.relativityLearnedCount(S), 3);
  assert.equal(E.warpMastered(), true, '3/6 即掌握跃迁');
  assert.equal(R.nextRelativityPaper(S).id, 'rel_emc2', '后三篇继续可选研读');
});

test('v4.8.15 论文按顺序学习：付 CPS 起研，走完游戏天才算完成', () => {
  setup({ starCps: 1000, expeditionsDone: 50 });
  const rpBefore = S.rp;
  assert.equal(E.jumpMult(), 1);
  assert.equal(E.buyRelativityPaper('rel_brownian').ok, false, '不能跳过第一篇');
  const r = E.buyRelativityPaper('rel_light');
  assert.equal(r.ok, true);
  assert.ok(S.starCps < 1000, '扣除 CPS');
  assert.equal(S.rp, rpBefore, '不再消耗 RP');
  assert.equal(R.relPaperLearned(S, 'rel_light'), false, '起研当帧不算完成');
  assert.ok(E.paperResearchState(), '应记录进行中的研读');
  assert.match(E.buyRelativityPaper('rel_light').reason, /正在研读/, '同一时间只能研读一篇');
  finishPaper('rel_light');
  assert.equal(R.relPaperLearned(S, 'rel_light'), true, '工期走完即完成');
  assert.equal(E.paperResearchState(), null, '完成后清空研读槽位');
  assert.ok(Math.abs(E.jumpMult() - 1.03) < 1e-9, '光量子论文提供 +3% 航行效率');
  assert.equal(R.nextRelativityPaper(S).id, 'rel_brownian');
});

test('v5.1.0-alpha 研读按游戏天推进：不满工期不结题', () => {
  setup({ starCps: 1000 });
  const r = E.buyRelativityPaper('rel_light');
  assert.equal(r.ok, true);
  E.tickExpeditions(0.5 * SEC_PER_DAY); // 只过半天
  assert.equal(R.relPaperLearned(S, 'rel_light'), false);
  const state = E.paperResearchState();
  assert.ok(state && Math.abs(state.remain - 0.5) < 1e-6, `剩余应约 0.5 天，实际 ${state && state.remain}`);
  E.tickExpeditions(0.6 * SEC_PER_DAY);
  assert.equal(R.relPaperLearned(S, 'rel_light'), true);
});

test('v5.0 相对论只校验 CPS：满足 CPS 即可研读，不再要求累计远征', () => {
  setup({ starCps: 1000, expeditionsDone: 1 });
  let r = E.buyRelativityPaper('rel_light');
  assert.equal(r.ok, true, 'CPS 足够即可研读');
  setup({ starCps: 1, expeditionsDone: 50 });
  r = E.buyRelativityPaper('rel_light');
  assert.equal(r.ok, false);
  assert.match(r.reason, /CPS 不足/);
});

test('5.3：跃迁理论研究项已移除；跃迁效率只由论文链提供', () => {
  setup({ starCps: 100000, expeditionsDone: 100 });
  for (const p of R.RELATIVITY_PAPERS) {
    assert.equal(E.buyRelativityPaper(p.id).ok, true, `应可起研 ${p.id}`);
    finishPaper(p.id);
    assert.equal(R.relPaperLearned(S, p.id), true, `${p.id} 走完工期应完成`);
  }
  assert.equal(E.warpMastered(), true);
  assert.ok(Math.abs(E.jumpMult() - 1.30) < 1e-9, '六篇论文合计 +30% 效率');
  assert.equal(RP_JUMP, undefined, '5.3：大世界「跃迁理论」研究项已删除');
  assert.ok(!BALANCE.researchUpgs.some(u => u.id === 'rp_jump'), '研究表中不再有 rp_jump');
});

test('v4.8.14 质能等价论文降低跃迁燃料消耗', () => {
  setup({ starCps: 10000, expeditionsDone: 100 });
  const g = E.GALAXIES[0];
  const before = E.warpCost(g);
  for (const id of ['rel_light', 'rel_brownian', 'rel_sr']) {
    E.buyRelativityPaper(id);
    finishPaper(id);
  }
  const afterSR = E.warpCost(g);
  assert.equal(afterSR, before, '前三篇不减燃料');
  E.buyRelativityPaper('rel_emc2');
  finishPaper('rel_emc2');
  assert.ok(E.warpCost(g) < afterSR, '质能等价后跃迁燃料下降');
});

test('v4.8.14 旧档：已有跃迁理论等级自动继承掌握，但不再提供大世界乘区', () => {
  setup({ rpTheories: { rp_jump: 4 } });
  assert.equal(E.warpMastered(), true, '旧档继承掌握');
  assert.equal(R.relativityLearnedCount(S), 0, '论文进度仍从 0 开始，可继续研读拿加成');
  assert.equal(E.jumpMult(), 1, '5.3：跃迁效率只由论文链与星际科技线提供');
});

test('v4.8.14 星图面板包含相对论研究区块', () => {
  const src = readFileSync(new URL('../src/modules/expedition.js', import.meta.url), 'utf8');
  assert.ok(src.includes('相对论研究'), '应有相对论研究标题');
  assert.ok(src.includes('data-rel-paper'), '应有论文购买入口');
  assert.ok(src.includes('warpMastered'), '跃迁入口应受掌握状态门控');
});
