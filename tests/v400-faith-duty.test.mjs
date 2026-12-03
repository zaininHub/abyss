// v4.4.0 P2 宗教线程（驻扎：EP→FP 占用型）——DUTY 契约 / 派驻判定链 / 产出与停供 / 欠 EP 死锁 / 冷静期
// 口径（设计稿 §4.1，用户拍板③）：驻扎线程 c.org 不产本职、退出智能分配；EP 从存量扣（流水）；
// 产 0.02 FP/s × 阶数 × 组织效率 × 心境；欠 EP 8 游戏时宽限后死锁；召回/叛离进 5 游戏天冷静期。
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

const { DUTY, ORG_THREAD_GATE, ORG_SLOT_BASE, dutyTierOf, FAITH_ORGS, DEFAULT_ORG_BY_LINE } =
  await import('../src/data/faithCampaigns.js');
const { S, defaultState } = await import('../src/state.js');
const { ensureChron, stepDuty, assignToOrg, recallFromOrg, dutyPool, idleCount, dutyEpPerSec, orgGateMet, ensureBuildings, orgLive, buyBuilding } =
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
  // v4.4.0 P3：组织解锁=发源地建成——夹具同步盖楼（听雪廊·玄门）
  ensureBuildings();
  S.religion.buildings.xuelang = { lv: 3, startedAt: null, startLv: 2 };
  return chron;
}

test('D1 DUTY 契约（10:1 基准 / 阶数倍率 / 宽限与冷静期）', () => {
  assert.equal(DUTY.epPerSec, 2);
  assert.equal(DUTY.fpPerSec, 0.02);
  assert.deepEqual(DUTY.tierMult, [1, 2, 4, 8]);
  assert.equal(DUTY.debtGraceGh, 8);
  assert.equal(DUTY.coolDays, 5);
  assert.equal(DUTY.warnGh, 1.2);
  assert.equal(DUTY.recoverGh, 2.4);
  assert.equal(ORG_SLOT_BASE, 3);
  assert.deepEqual(ORG_THREAD_GATE, { xuanmen: 3, riyue: 3, tianqi: 6, yueying: 6, shangjin: 10, guxing: 10 });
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

test('D3 派驻判定链：组织未确立拒 / leader 拒 / 门槛拒 / 成功落账', () => {
  fresh();
  const chron = establishOrg('xuanmen');
  // 未确立组织（tianqi 无账）——先造一条欧陆线账但 org 为空
  chron.lines.oulu = { days: 0, pages: 0, nextAt: 0, eraState: 'active', eraIdx: 0, steps: {}, lastCh: 4, gateMet: true, ann: 0 };
  S.cultists = [mkC('a', 2), mkC('b', 2), mkC('c', 2), mkC('d', 2)];
  assert.equal(assignToOrg('a', 'tianqi').ok, false, '组织身份未确立应拒');
  assert.equal(assignToOrg('a', 'nosuch').ok, false, '未知组织应拒');
  // 门槛：空闲 4 ≥ 3（xuanmen 门槛），可派
  assert.equal(idleCount(), 4);
  const r = assignToOrg('a', 'xuanmen');
  assert.equal(r.ok, true, `派驻应成功：${r.reason || ''}`);
  assert.equal(S.cultists[0].org, 'xuanmen');
  assert.equal(idleCount(), 3);
  // leader 拒
  S.cultists[1].leader = true;
  assert.equal(assignToOrg('b', 'xuanmen').ok, false);
  S.cultists[1].leader = false;
  // 门槛只在首次开启驻扎时查（n=0）；a 已驻扎后填槽只看殿位（3）
  const rb = assignToOrg('b', 'xuanmen');
  assert.equal(rb.ok, true, `b 应可派驻：${rb.reason || ''}`);
  const rc = assignToOrg('c', 'xuanmen');
  assert.equal(rc.ok, true, `c 应可派驻：${rc.reason || ''}`);
  assert.equal(assignToOrg('d', 'xuanmen').ok, false, '槽满应拒');
  // 驻扎线程不占岗位池：再派去别的组织应因门槛/槽位拒绝而不是串组织
  assert.equal(dutyPool().filter(c => c.org === 'xuanmen').length, 3);
});

test('D4 stepDuty 产出：EP 流水扣账 + FP 0.02×阶数×心境；停供不吃 EP 不产 FP', () => {
  fresh();
  establishOrg('xuanmen');
  S.cultists = [mkC('a', 2, { mood: '高效' }), mkC('b', 2), mkC('c', 2)]; // 首开门槛需 3 空闲
  assert.equal(assignToOrg('a', 'xuanmen').ok, true);
  S.upgrades.faith_vault = 0; // 容量=100，足够容纳
  // 心境高效 = 1.5（组织线程走完整 MOOD_MULT）
  assert.ok(Math.abs(moodMultFor(S.cultists[0]) - 1.5) < 1e-9);
  const dt = 1;
  const ep0 = ledgerPeek('ep');
  stepDuty(dt);
  const took = ep0 - ledgerPeek('ep');
  assert.ok(Math.abs(took - DUTY.epPerSec * dt) < 1e-9, `EP 流水应扣 ${DUTY.epPerSec}/s，实扣 ${took}`);
  assert.ok(Math.abs(S.faith - DUTY.fpPerSec * 1.5 * dt) < 1e-9, `FP 应产 ${DUTY.fpPerSec * 1.5}/s，实产 ${S.faith}`);
  // 停供：不吃 EP 不产 FP
  S.religion.duty.off.xuanmen = true;
  const f0 = S.faith;
  const p0 = ledgerPeek('ep');
  stepDuty(dt);
  assert.equal(ledgerPeek('ep'), p0, '停供不应扣 EP');
  assert.equal(S.faith, f0, '停供不应产 FP');
  S.religion.duty.off.xuanmen = false;
});

test('D5 欠 EP 死锁：宽限 8 游戏时后停产+全池死锁；补 EP 恢复', () => {
  fresh();
  establishOrg('xuanmen');
  S.cultists = [mkC('a', 2), mkC('b', 2), mkC('c', 2)];
  assignToOrg('a', 'xuanmen');
  S.upgrades.faith_vault = 0;
  ledgerFlush(); // 清空帧内流水（take 累计无法回退，直接清）
  S.ep = 0.5; // EP 归零（欠供）
  const dt = SEC_PER_GAMEHOUR; // 每次 1 游戏时
  for (let i = 0; i < 8; i++) stepDuty(dt);
  assert.equal(S.religion.duty.state, 'dead', '8 游戏时宽限后应死锁');
  assert.equal(S.cultists[0].mood, '死锁', '死锁应全池跌落');
  const f0 = S.faith;
  stepDuty(dt);
  assert.equal(S.faith, f0, '死锁应停产');
  // 补足 EP → 恢复供能
  S.ep = 1e9;
  stepDuty(dt);
  assert.equal(S.religion.duty.state, 'ok', 'EP 回升应恢复');
});

test('D6 召回冷静期：c.org 清空 + 5 游戏天内拒绝再派', () => {
  fresh();
  establishOrg('xuanmen');
  S.cultists = [mkC('a', 2), mkC('b', 2), mkC('c', 2)];
  assignToOrg('a', 'xuanmen');
  const r = recallFromOrg('a');
  assert.equal(r.ok, true);
  assert.equal(S.cultists[0].org, null);
  assert.ok(S.cultists[0]._coolUntil > 0, '应记冷静期终点');
  const until = S.cultists[0]._coolUntil;
  assert.ok(Math.abs(until - (S.religion.duty.days + DUTY.coolDays)) < 1e-9);
  assert.equal(assignToOrg('a', 'xuanmen').ok, false, '冷静期内应拒');
  // 时间走过冷静期 → 可再派
  S.religion.duty.days = until + 1;
  assert.equal(assignToOrg('a', 'xuanmen').ok, true, '冷静期结束应可再派');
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

test('D10 dutyEpPerSec 口径：阶数倍率放大、停供组织不计入', () => {
  fresh();
  establishOrg('xuanmen');
  S.cultists = [mkC('a', 2), mkC('b', 8), mkC('c', 2)];
  assignToOrg('a', 'xuanmen');
  assignToOrg('b', 'xuanmen');
  assert.ok(Math.abs(dutyEpPerSec() - (2 * 1 + 2 * 2)) < 1e-9);
  S.religion.duty.off.xuanmen = true;
  assert.equal(dutyEpPerSec(), 0);
});

test('D11 orgGateMet 门槛语义：空闲线程不足拒绝（数值不外泄到 UI 由渲染层保证）', () => {
  fresh();
  establishOrg('xuanmen');
  S.cultists = [mkC('a', 2), mkC('b', 2)];
  assert.equal(orgGateMet('xuanmen'), false, '空闲 2 < 门槛 3');
  S.cultists.push(mkC('c', 2));
  assert.equal(orgGateMet('xuanmen'), true, '空闲 3 ≥ 门槛 3');
});
