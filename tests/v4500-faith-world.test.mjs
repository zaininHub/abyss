// v4.4.0 P4：大世界 FP 产线（§六）+ 回忆门槛（§七）
// A 组：纯数据契约；B 组：机制流程（stub 环境）。
import { test } from 'node:test';
import assert from 'node:assert/strict';

// ── stub 环境（先于任何 src import） ──
globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {}, clear: () => {} };
globalThis.window = { addEventListener() {} };
globalThis.requestAnimationFrame = () => {};

const {
  WORLD_PRODUCERS, worldUnlocked, worldCost, worldRate, buyWorldProducer, stepWorld,
  recapCost, recapEra, recapThreadGate, ensureChron, ensureBuildings, dutyPool, recruitPilgrim, disbandPilgrim,
  advanceStep, buyRelicPage, stepChronicle
} = await import('../src/modules/faithChronicle.js');
const { RECAP_DAYS, RELIC_FP_GATE, FAITH_LINES } = await import('../src/data/faithCampaigns.js');
const { ledgerFlush, ledgerPeek } = await import('../src/core/flowEngine.js');
const { faithCap } = await import('../src/data/religions.js');
const { SEC_PER_DAY, MS_PER_DAY } = await import('../src/core/time.js');
const state = await import('../src/state.js');
const { S } = state;

function fresh(chapter = 6) {
  const st = state.defaultState();
  for (const k of Object.keys(st)) S[k] = st[k];
  S.chapter = String(chapter);
  S.religion.unlocked = true;
  S.gameMs = 1; // v5.2.0：工期任务按游戏时钟（gameNow）判定，给一个正起点才能前拨
  ledgerFlush();
  return S;
}
// 把游戏时钟往前拨 n 天并跑一帧结算（残页寻访 / 战线一拍共用）。
function finishTask(days) {
  S.gameMs = (Number(S.gameMs) || 1) + days * MS_PER_DAY;
  stepChronicle(0.1);
}
function establishLine(lineId = 'zhongtu', orgId = 'xuanmen') {
  const chron = ensureChron();
  chron.lines[lineId] = {
    days: 999, pages: 3, nextAt: 0, eraState: 'active', eraIdx: 0,
    steps: { era1: { s1: 'pending', s2: 'pending' } }, lastCh: 4, gateMet: true, ann: 4,
    org: orgId
  };
  return chron;
}
function mkC(id, output, extra = {}) {
  return { id, name: `线程·${id}`, output, mood: '正常', ...extra };
}
function buildUp(id, lv = 1) {
  S.religion.buildings[id] = { lv, startedAt: null };
}

// ── A 组：数据契约 ──
test('A1 WORLD_PRODUCERS 表契约：3 座 / 显形线阶梯 1-2-3 / rate 与成本曲线', () => {
  assert.equal(WORLD_PRODUCERS.length, 3);
  assert.deepEqual(WORLD_PRODUCERS.map(w => w.needLines), [1, 2, 3]);
  assert.deepEqual(WORLD_PRODUCERS.map(w => w.rate), [0.05, 0.15, 0.5]);
  for (const w of WORLD_PRODUCERS) {
    assert.ok(w.id && w.name && w.icon && w.desc, `${w.id} 字段齐备`);
    assert.equal(w.cap, 25, `${w.id} cap 25`);
    assert.ok(w.base > 0 && w.growth > 1.6, `${w.id} 成本曲线`);
  }
  assert.equal(WORLD_PRODUCERS[1].needOrgAll, true, '圣座需各线发源地落成');
});

test('A2 回忆成本契约：RECAP_DAYS=1.0（v4.6.28 包 A）；保底 = 1.0×365×gateRate', () => {
  assert.equal(RECAP_DAYS, 1.0);
  const gates = { zhongtu: 0.25, oulu: 0.35, west: 0.5 };
  for (const [lineId, g] of Object.entries(gates)) {
    const def = FAITH_LINES.find(l => l.id === lineId);
    assert.equal(def.gateRate, g);
    assert.equal(recapCost(lineId), Math.ceil(1.0 * 365 * g), `${lineId} 保底成本`);
  }
  assert.equal(recapCost('zhongtu'), 92, '中土保底 92 FP；欧陆 128 / 西部 183');
});

// ── B 组：机制流程 ──
test('B1 worldUnlocked：显形线数 + 组织建成门槛', () => {
  fresh(9);
  const chron = ensureChron();
  // 0 线显形：全锁
  for (const l of FAITH_LINES) chron.lines[l.id] = { days: 0, pages: 0, nextAt: 0, ann: 0, eraIdx: 0, eraState: 'locked', steps: {}, lastCh: 9, gateMet: false };
  assert.equal(worldUnlocked('workshop'), false);
  // 1 线显形但无组织建成：workshop 仍锁
  chron.lines.zhongtu.gateMet = true;
  assert.equal(worldUnlocked('workshop'), false, '任一组织未建成');
  buildUp('xuelang', 1);
  assert.equal(worldUnlocked('workshop'), true, '1 线显形 + 组织建成');
  assert.equal(worldUnlocked('holysee'), false, '圣座需 2 线');
  // 2 线显形（欧陆也显形+组织建成）
  chron.lines.oulu.gateMet = true;
  assert.equal(worldUnlocked('holysee'), false, '欧陆发源地未落成');
  buildUp('antang', 1);
  assert.equal(worldUnlocked('holysee'), true, '2 线显形 + 各线组织建成');
  // 3 线：holycity
  chron.lines.west.gateMet = true;
  assert.equal(worldUnlocked('holycity'), true, '3 线显形');
});

test('B2 buyWorldProducer：EP 扣款 + worldRate 累计 + 上限', () => {
  fresh(9);
  const chron = ensureChron();
  chron.lines.zhongtu = { days: 0, pages: 0, nextAt: 0, ann: 0, eraIdx: 0, eraState: 'locked', steps: {}, lastCh: 9, gateMet: true };
  buildUp('xuelang', 1);
  S.ep = 5e17; // v4.6.28 review 降价：workshop base 1e17（=ch11 峰值存量 4 倍）
  const r = buyWorldProducer('workshop');
  assert.equal(r.ok, true, r.reason || '');
  assert.equal(S.religion.world.workshop, 1);
  assert.equal(S.ep, 5e17 - 1e17);
  assert.ok(Math.abs(worldRate() - 0.05) < 1e-9, 'worldRate = lv×rate');
  assert.equal(buyWorldProducer('holysee').ok, false, '圣座未解锁拒');
  // cap 25
  S.religion.world.workshop = 25;
  assert.equal(buyWorldProducer('workshop').ok, false, '已满规模拒');
  // EP 不足
  S.religion.world.workshop = 0;
  S.ep = 100;
  assert.equal(buyWorldProducer('workshop').ok, false, 'EP 不足拒');
});

test('B3 stepWorld：产 FP（乘区后）+ 满 cap 停 + 不耗 EP', () => {
  fresh(9);
  const chron = ensureChron();
  chron.lines.zhongtu = { days: 0, pages: 0, nextAt: 0, ann: 0, eraIdx: 0, eraState: 'locked', steps: {}, lastCh: 9, gateMet: true };
  buildUp('xuelang', 1);
  S.religion.world = { workshop: 2 }; // 0.10 FP/s 基础
  S.faith = 0;
  S.ep = 1e9;
  const epBefore = S.ep + ledgerPeek('ep');
  stepWorld(SEC_PER_DAY);
  assert.ok(S.faith > 0, '产线有产出');
  assert.equal(S.ep + ledgerPeek('ep'), epBefore, '运行不耗 EP');
  // 满 cap 停
  S.faith = faithCap();
  const before = S.faith;
  stepWorld(SEC_PER_DAY);
  assert.equal(S.faith, before, '满仓停');
});

test('B4 recapCost 随线发展抬升：朝圣者编制耗率 > gateRate 时按耗率计', () => {
  fresh(9);
  establishLine();
  buildUp('xuelang', 1);
  // 招募 2 名朝圣者（output 8 → tier 2）→ 0.03×2×2=0.12 FP/s < 保底 0.25 → 走保底
  S.faith = 1e9; // v4.6.66：招募改 FP 消耗
  recruitPilgrim('xuanmen');
  recruitPilgrim('xuanmen');
  assert.equal(recapCost('zhongtu'), 92, 'max(耗率 0.12, 保底 0.25) = 0.25 → 92');
  // 耗率超过保底：5 名朝圣者（0.03×2×5=0.30）> 0.25
  if (!S.religion.orgs.xuanmen) S.religion.orgs.xuanmen = { lv: 0, startedAt: null, chips: 0, wins: 0, epBonus: 0 };
  S.religion.orgs.xuanmen.lv = 1; // 槽 6（效率 1.1）
  recruitPilgrim('xuanmen'); recruitPilgrim('xuanmen'); recruitPilgrim('xuanmen');
  const per = 0.03 * 2 * 1.1 * 5; // 0.33 > 保底 0.25
  assert.equal(recapCost('zhongtu'), Math.ceil(1.0 * 365 * per), 'max(耗率 0.33, 保底 0.25) → 121');
});

test('B5 recapEra：跳过纪重开（eraIdx 回退 + steps pending + 节拍重置）', () => {
  fresh(12);
  const chron = ensureChron();
  // 模拟 ch12 老档：一纪跳过（eraIdx=1 二纪 active）
  chron.lines.zhongtu = {
    days: 0, pages: 3, nextAt: 0, ann: 0, eraIdx: 1, eraState: 'active',
    steps: { era1: { s1: 'pending', s2: 'pending', s3: 'pending' }, era2: { z2s1: 'pending' } },
    lastCh: 12, gateMet: true, org: 'xuanmen'
  };
  buildUp('xuelang', 1);
  S.faith = 10000; // v4.6.66：招募改 FP 消耗（需在招募前给足）
  recruitPilgrim('xuanmen'); recruitPilgrim('xuanmen'); // 编制门槛 2
  const r = recapEra('zhongtu', 0);
  assert.equal(r.ok, true, r.reason || '');
  const line = chron.lines.zhongtu;
  assert.equal(line.eraIdx, 0, 'eraIdx 回退到一纪');
  assert.equal(line.eraState, 'active', 'ch12 ≥ 一纪 floorCh 3 → active');
  assert.equal(line.stepTask, null, '上一纪未跑完的推进任务作废（不跨纪串账）');
  assert.ok(line.steps.era1.s1 === 'pending', 'steps pending 可推进');
  assert.ok(S.faith < 10000, '扣了回忆成本');
  // 非跳过纪拒
  assert.equal(recapEra('zhongtu', 1).ok, false, 'eraIdx 之后/当前纪不能走跳过重开');
});

test('B6 回忆后推进：只消耗 FP，不再发 EP', () => {
  fresh(12);
  const chron = ensureChron();
  chron.lines.zhongtu = {
    days: 0, pages: 3, nextAt: 0, ann: 0, eraIdx: 1, eraState: 'active',
    steps: { era1: { s1: 'pending', s2: 'pending', s3: 'pending' }, era2: { z2s1: 'pending' } },
    lastCh: 12, gateMet: true, org: 'xuanmen'
  };
  buildUp('xuelang', 1);
  S.faith = 50000; // v4.6.66：招募改 FP 消耗（需在招募前给足）
  recruitPilgrim('xuanmen'); recruitPilgrim('xuanmen');
  assert.equal(recapEra('zhongtu', 0).ok, true);
  S.ep = 0;
  const faithBefore = S.faith;
  const r = advanceStep('zhongtu', 's1');
  assert.equal(r.ok, true, r.reason || '');
  assert.equal(S.ep, 0, '推进不再发放 EP');
  assert.equal(S.faith, faithBefore - 5000, 's1 消耗 stepCost(500)=5000 FP');
});

test('B7 转生重玩：claimed 已登记 → 回忆重开推进仅回看剧情', () => {
  fresh(6);
  establishLine();
  // 模拟转生前已领过 s1
  const chron = ensureChron();
  chron.lines.zhongtu.claimed = { era1: { s1: true } };
  buildUp('xuelang', 1);
  S.faith = 50000;
  S.ep = 0;
  const r = advanceStep('zhongtu', 's1');
  assert.equal(r.ok, true, r.reason || '');
  finishTask(r.days); // v5.2.0：付 FP 只起工期，到点才播剧情
  assert.equal(S.ep, 0, '拍点奖励不重发');
  assert.ok(chron.feed.some(f => f.txt.includes('回看')), 'feed 标注回看');
});

test('B8 recapThreadGate：编制门槛 = ceil(主组织槽位/2)（0 级槽 3 → 2）', () => {
  assert.equal(recapThreadGate('zhongtu'), 2, '中土 ceil(3/2) → 2');
  assert.equal(recapThreadGate('oulu'), 2, '欧陆 ceil(3/2) → 2');
  assert.equal(recapThreadGate('west'), 2, '西部 ceil(3/2) → 2');
});

test('B9 recapEra 门槛拒绝：FP 不足 / 空闲线程不足', () => {
  fresh(12);
  ensureChron().lines.zhongtu = {
    days: 0, pages: 3, nextAt: 0, ann: 0, eraIdx: 1, eraState: 'active',
    steps: { era1: { s1: 'pending', s2: 'pending', s3: 'pending' }, era2: { z2s1: 'pending' } },
    lastCh: 12, gateMet: true, org: 'xuanmen'
  };
  buildUp('xuelang', 1);
  S.faith = 10;
  S.ep = 1e9;
  recruitPilgrim('xuanmen'); recruitPilgrim('xuanmen');
  assert.equal(recapEra('zhongtu', 0).ok, false, 'FP 不足拒');
  S.faith = 100000;
  for (const c of dutyPool()) disbandPilgrim(c.id);
  assert.equal(recapEra('zhongtu', 0).ok, false, '编制不足拒');
});
