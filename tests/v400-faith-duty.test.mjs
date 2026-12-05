// v4.6.28 朝圣者编制制（原 v4.4.0 P2 派驻制已退役）——DUTY 契约 / 招募判定链 / 产出与停供 / 欠 EP 死锁 / 组织冷静期
// 口径（用户拍板「线程宗教同步改造」）：朝圣者=各组织 EP 计价招募的编制线程（c.org），不产本职、薪资减半；
// 产 0.03 FP/s × tier2 × 组织效率 × 心境；欠 EP 8 游戏时宽限后死锁；对决败方=解散+组织冷静期（招募价 ×1.5）。
import { test } from 'node:test';
import assert from 'node:assert/strict';

// ---- 环境夹具（范式 A：stub localStorage/window 后直拉 src）----
globalThis.localStorage = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
  clear: () => {},
  key: () => null,
  length: 0,
};
globalThis.window = { addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }) };

const { DUTY, ORG_SLOT_BASE, dutyTierOf, FAITH_ORGS, DEFAULT_ORG_BY_LINE, orgRecruitDiscount } =
  await import('../src/data/faithCampaigns.js');
const { S, defaultState } = await import('../src/state.js');
const { ensureChron, stepDuty, recruitPilgrim, disbandPilgrim, pilgrimCost, dutyPool, dutyFpDrainPerSec, ensureBuildings, orgLive, buyBuilding, orgSlots, loyaltyOf, unityOf, chipMult, rallyChipsOf } =
  await import('../src/modules/faithChronicle.js');
const { ledgerPeek, ledgerFlush } = await import('../src/core/flowEngine.js');
const { moodMultFor, MOOD_MULT, MOOD_MULT_PLAIN } = await import('../src/data/threads.js');
const { SEC_PER_GAMEHOUR } = await import('../src/core/time.js');

function fresh() {
  Object.assign(S, defaultState());
  S.ep = 1e9;
  S.faith = 0;
  S.upgrades = { ...S.upgrades };
  S.cultists = [];
  S.religion = { ...S.religion, unlocked: true };
}

function mkC(id, output, extra = {}) {
  return { id, name: `线程·${id}`, output, mood: '正常', ...extra };
}

function establishOrg(orgId = 'xuanmen') {
  const chron = ensureChron();
  chron.lines.zhongtu = {
    days: 999, pages: 3, nextAt: 0, eraState: 'active', eraIdx: 0,
    steps: { era1: { s1: 'done', s2: 'pending' } }, lastCh: 4, gateMet: true, ann: 4,
    org: orgId,
  };
  // v4.4.0 P3：组织解锁=发源地建成——夹具同步盖楼（听雪廊·玄门）+ 组织账本
  ensureBuildings();
  S.religion.buildings.xuelang = { lv: 3, startedAt: null, startLv: 2 };
  if (!S.religion.orgs) S.religion.orgs = {};
  if (!S.religion.orgs[orgId]) S.religion.orgs[orgId] = { lv: 0, startedAt: null, chips: 0, wins: 0, epBonus: 0 };
  return chron;
}

test('D1 DUTY 契约（10:1 基准 / 阶数倍率 / 宽限与冷静期）', () => {
  assert.equal(DUTY.epPerSec, 2);
  assert.equal(DUTY.fpPerSec, 0.03, '包 A：0.02→0.03');
  assert.equal(DUTY.fpDrainPerSec, 0.1, 'v4.6.64：宗室线程吃 FP');
  assert.equal(DUTY.loyaltyPerSec, 0.05, 'v4.6.64：宗室线程产忠诚度');
  assert.equal(DUTY.pilgrimOutput, 8, '朝圣者执行者档 → tier 2');
  assert.deepEqual(DUTY.tierMult, [1, 2, 4, 8]);
  assert.equal(DUTY.debtGraceGh, 8);
  assert.equal(DUTY.coolDays, 8); // v4.6.28 review：5 天=50 真实分钟太轻
  assert.equal(DUTY.warnGh, 1.2);
  assert.equal(DUTY.recoverGh, 2.4);
  assert.equal(DUTY.recruitBase, 300);
  assert.equal(DUTY.recruitGrowth, 1.35);
  assert.equal(ORG_SLOT_BASE, 3);
  assert.equal(orgRecruitDiscount({ religion: { orgs: { xuanmen: { lv: 2 } } } }), 0.1, '丁：最高堂口 ×5%');
  assert.equal(orgRecruitDiscount({ religion: { orgs: { xuanmen: { lv: 9 } } } }), 0.15, '丁 cap 15%');
  for (const o of ['xuanmen', 'riyue', 'tianqi', 'yueying', 'shangjin', 'guxing']) {
    assert.ok(FAITH_ORGS[o], `组织 ${o} 缺定义`);
  }
  assert.equal(DEFAULT_ORG_BY_LINE.zhongtu, 'xuanmen');
  assert.equal(DEFAULT_ORG_BY_LINE.oulu, 'tianqi');
  assert.equal(DEFAULT_ORG_BY_LINE.west, 'shangjin');
  assert.equal(dutyTierOf({ output: 2 }), 1);
  assert.equal(dutyTierOf({ output: 8 }), 2);
  assert.equal(dutyTierOf({ output: 35 }), 3);
  assert.equal(dutyTierOf({ output: 150 }), 4);
});

test('D2 ensureChron 建宗教线程池账本（挂 S.religion.duty）', () => {
  fresh();
  ensureChron();
  const duty = S.religion.duty;
  assert.ok(duty, '应建线程池账本');
  assert.equal(duty.state, 'ok');
  assert.equal(duty.debtGh, 0);
  assert.ok(duty.off && typeof duty.off === 'object');
});

test('D3 招募判定链：未知组织拒 / 发源地未成拒 / EP 不足拒 / 槽满拒 / 成功落账', () => {
  fresh();
  const chron = establishOrg('xuanmen');
  S.cultists = [];
  assert.equal(recruitPilgrim('nosuch').ok, false, '未知组织应拒');
  assert.equal(recruitPilgrim('guxing').ok, false, '发源地未落成应拒');
  S.faith = 100;
  assert.equal(recruitPilgrim('xuanmen').ok, false, 'FP 不足应拒');
  S.faith = 1e9;
  const r = recruitPilgrim('xuanmen');
  assert.equal(r.ok, true, `招募应成功：${r.reason || ''}`);
  assert.equal(r.cost, 300);
  assert.equal(S.cultists[0].org, 'xuanmen');
  assert.equal(S.cultists[0].output, 8, '朝圣者执行者档');
  assert.equal(S.cultists[0].profession, null);
  // 编制内递增价
  assert.equal(pilgrimCost('xuanmen'), Math.ceil(300 * 1.35));
  // 槽满拒（0 级 3 槽）
  recruitPilgrim('xuanmen');
  recruitPilgrim('xuanmen');
  assert.equal(recruitPilgrim('xuanmen').ok, false, '槽满应拒');
  assert.equal(dutyPool().filter(c => c.org === 'xuanmen').length, 3);
});

test('D4 stepDuty 产出：吃 FP 产忠诚度；EP 不动；停用不吃 FP 不产忠诚', () => {
  fresh();
  establishOrg('xuanmen');
  S.faith = 1000; // v4.6.66：招募改 FP 消耗
  recruitPilgrim('xuanmen');
  S.upgrades.faith_vault = 0; // 容量=100，足够容纳
  S.faith = 50; // 有 FP 可烧
  // 心境：出厂正常 ×1；高效 = 1.5（朝圣者走完整 MOOD_MULT）
  assert.ok(Math.abs(moodMultFor(S.cultists[0]) - 1) < 1e-9);
  S.cultists[0].mood = '高效';
  assert.ok(Math.abs(moodMultFor(S.cultists[0]) - 1.5) < 1e-9);
  const dt = 1;
  const ep0 = S.ep;
  const f0 = S.faith;
  const loy0 = loyaltyOf('xuanmen');
  stepDuty(dt);
  assert.equal(S.ep, ep0, '宗室线程不再吃 EP');
  assert.ok(Math.abs((f0 - S.faith) - DUTY.fpDrainPerSec * 2 * dt) < 1e-9, `FP 应扣 ${DUTY.fpDrainPerSec * 2}/s，实扣 ${f0 - S.faith}`);
  const unityB = 1 + unityOf('xuanmen') * 0.01; // v4.6.66：团结度 +1%/点
  assert.ok(Math.abs((loyaltyOf('xuanmen') - loy0) - DUTY.loyaltyPerSec * 2 * 1.5 * unityB * dt) < 1e-9, `忠诚度应产 ${DUTY.loyaltyPerSec * 2 * 1.5 * unityB}/s，实产 ${loyaltyOf('xuanmen') - loy0}`);
  // 停用：不吃 FP 不产忠诚
  S.religion.duty.off.xuanmen = true;
  const f1 = S.faith;
  const l1 = loyaltyOf('xuanmen');
  stepDuty(dt);
  assert.equal(S.faith, f1, '停用不应扣 FP');
  assert.equal(loyaltyOf('xuanmen'), l1, '停用不应产忠诚度');
  S.religion.duty.off.xuanmen = false;
});

test('D5 欠 FP 死锁：宽限 8 游戏时后停产+全池死锁；补 FP 恢复', () => {
  fresh();
  establishOrg('xuanmen');
  S.faith = 1000;
  recruitPilgrim('xuanmen');
  S.upgrades.faith_vault = 0;
  S.faith = 0.2; // FP 归零（欠供）
  const dt = SEC_PER_GAMEHOUR; // 每次 1 游戏时
  for (let i = 0; i < 8; i++) stepDuty(dt);
  assert.equal(S.religion.duty.state, 'dead', '8 游戏时宽限后应死锁');
  assert.equal(S.cultists[0].mood, '死锁', '死锁应全池跌落');
  const l0 = loyaltyOf('xuanmen');
  stepDuty(dt);
  assert.equal(loyaltyOf('xuanmen'), l0, '死锁应停产');
  // 补足 FP → 恢复运行
  S.faith = 1e9;
  stepDuty(dt);
  assert.equal(S.religion.duty.state, 'ok', 'FP 回升应恢复');
});

test('D6 组织冷静期：对决落败 _coolUntil 落账 + 冷静期拒招募 + 招募价 ×1.5 + 解散', () => {
  fresh();
  establishOrg('xuanmen');
  S.faith = 1e9;
  recruitPilgrim('xuanmen');
  // 对决落败口径：stepRivalry 落 lo._coolUntil——这里直设账本验证招募链
  S.religion.orgs.xuanmen._coolUntil = S.religion.duty.days + DUTY.coolDays;
  const n0 = S.cultists.length;
  assert.equal(recruitPilgrim('xuanmen').ok, false, '冷静期内应拒');
  // 冷静期价签（UI 灰显前展示口径）也 ×1.5
  assert.ok(pilgrimCost('xuanmen') > 300, '冷静期价 ×1.5');
  // 时间走过冷静期 → 可再招
  S.religion.duty.days += DUTY.coolDays + 1;
  assert.equal(recruitPilgrim('xuanmen').ok, true, '冷静期结束应可再招');
  assert.equal(S.cultists.length, n0 + 1);
  // 解散：直接移除
  const dis = disbandPilgrim(S.cultists[n0].id);
  assert.equal(dis.ok, true);
  assert.equal(S.cultists.length, n0);
  assert.equal(disbandPilgrim(99999).ok, false, '未知线程拒');
});

test('D7 智能分配排除组织驻扎线程（源码守卫）', async () => {
  const src = await (await import('node:fs/promises')).readFile(new URL('../src/modules/threadBinding.js', import.meta.url), 'utf-8');
  assert.match(src, /if \(c\.org\) continue;\s*\/\/ v4\.4\.0 P2/, 'autoAssignThreads 应跳过驻扎线程');
});

test('D8 心境拉平：普通线程高效/优化/超频一律 ×1，阻塞/死锁保留惩罚；组织线程走全表', () => {
  assert.equal(moodMultFor({ mood: '高效' }), 1);
  assert.equal(moodMultFor({ mood: '优化' }), 1);
  assert.equal(moodMultFor({ mood: '超频' }), 1);
  assert.ok(Math.abs(moodMultFor({ mood: '阻塞' }) - 0.7) < 1e-9);
  assert.ok(Math.abs(moodMultFor({ mood: '死锁' }) - 0.4) < 1e-9);
  assert.ok(Math.abs(moodMultFor({ mood: '高效', org: 'xuanmen' }) - 1.5) < 1e-9);
  assert.ok(Math.abs(moodMultFor({ mood: '超频', org: 'xuanmen' }) - 3) < 1e-9);
});

test('D9 tickReligion 挂 stepDuty（在线口径：paused 早退之后）', async () => {
  const fs = await import('node:fs/promises');
  const src = await fs.readFile(new URL('../src/modules/religions.js', import.meta.url), 'utf-8');
  assert.match(src, /stepDuty\(dt\);/);
  const idxPaused = src.indexOf('if (S.paused) return;');
  const idxDuty = src.indexOf('stepDuty(dt);');
  assert.ok(idxDuty > idxPaused, 'stepDuty 必须在 paused 早退之后');
});

test('D10 dutyFpDrainPerSec 口径：tier 放大、停用组织不计入', () => {
  fresh();
  establishOrg('xuanmen');
  S.faith = 1e9;
  recruitPilgrim('xuanmen'); // output 8 → tier 2
  S.religion.orgs.xuanmen.lv = 1; // 扩槽到 5
  const c = mkC('b', 35, { org: 'xuanmen' }); // 架构师档旧账（档位表兼容）
  S.cultists.push(c);
  const want = DUTY.fpDrainPerSec * (2 + 3);
  assert.ok(Math.abs(dutyFpDrainPerSec() - want) < 1e-9, `t2+t3 应为 ${want}/s，实际 ${dutyFpDrainPerSec()}`);
  S.religion.duty.off.xuanmen = true;
  assert.equal(dutyFpDrainPerSec(), 0);
});

test('D11 招募价曲线与槽位契约（空闲门槛已随派驻制退役）', () => {
  fresh();
  establishOrg('xuanmen');
  assert.equal(pilgrimCost('xuanmen'), 300);
  assert.equal(orgSlots('xuanmen'), 3, '0 级 3 槽');
  S.religion.orgs.xuanmen.lv = 2;
  assert.equal(orgSlots('xuanmen'), 9, '每级 +3 槽（ORG_UPG_SLOT=3，升级链 3/6/9/12）');
  S.faith = 1e9;
  recruitPilgrim('xuanmen');
  assert.equal(pilgrimCost('xuanmen'), Math.ceil(300 * 1.35), '按编制数递增');
});
