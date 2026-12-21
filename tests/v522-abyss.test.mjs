// v5.2.2 专项：政策倒计时下线 / 裂隙不连刷 / 裂隙只产 DM / 按类递进揭示 + 逐项游戏天工期。
//
// 覆盖用户 12-11 第 4 轮反馈的 1~3 条（第 4 条 CH 见 tests/chapters/resource-health.mjs）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = p => readFileSync(join(ROOT, p), 'utf8');

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, clear() {} };
globalThis.window = { addEventListener() {} };
globalThis.document = {
  getElementById: () => null,
  createElement: () => ({ style: {}, classList: { add() {}, remove() {}, toggle() {} }, addEventListener() {} }),
  body: { classList: { add() {}, remove() {} } },
  addEventListener() {},
};

const { S, defaultState, load } = await import('../src/state.js');
const { MS_PER_DAY } = await import('../src/core/time.js');
const RIFT = await import('../src/modules/rift.js');
const RELICS = await import('../src/modules/relics.js');
const WORK = await import('../src/modules/abyssWork.js');
const TRACKS = await import('../src/data/abyssTracks.js');
const RDATA = await import('../src/data/relics.js');

function base(extra = {}) {
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, defaultState());
  Object.assign(S, {
    chapter: '12', ep: 1e9, dm: 100, riftEmber: 100,
    upgrades: { scooter: 1 }, resDiscovered: { dm: true, rp: true },
    gameMs: 1 + MS_PER_DAY, _riftSeen: true, _riftThreadUnlocked: true,
    riftUpgrades: {}, relics: {}, abyssWork: { rift: {}, relic: {} },
  }, extra);
  return S;
}

test('A1 大 dt / 后台补偿不会连续刷裂隙（每帧 lucky 掷骰已下线）', () => {
  const st = base({ riftEmber: 0 });
  st._riftT = 0; st._riftNextSec = 0; st.activeRift = null; st.riftAuto = null;
  st._riftCatchup = 3600; // 一次性补 6 游戏天
  const orig = Math.random;
  Math.random = () => 0.5; // jitter 固定 1.0，need = spawnSec = 3600 游戏秒
  try {
    RIFT.tickRift(0);
    assert.ok(st.activeRift, '计时到点必出第一只');
    st.activeRift = null; // 玩家立即封印
    RIFT.tickRift(0);
    assert.equal(st.activeRift, null, '下一帧不得立刻再出（旧 lucky 会必出）');
    for (let i = 0; i < 5; i++) {
      st.activeRift = null;
      RIFT.tickRift(600); // 1 游戏天
      assert.equal(st.activeRift, null, `第 ${i + 1} 天不得提前出现`);
    }
    st.activeRift = null;
    RIFT.tickRift(600); // 第 6 游戏天，间隔重新攒满
    assert.ok(st.activeRift, '间隔满后才出第二只');
    assert.doesNotMatch(read('src/modules/rift.js'), /const lucky\s*=/, '每帧独立掷骰应彻底删除');
  } finally { Math.random = orig; }
});

test('A2 封印 / 拥抱 / 深入只产 DM，余烬不再由裂隙发放', () => {
  const st = base({ riftEmber: 0 });
  st.activeRift = { power: 1, level: 1, sealCost: 10, firstRift: false, dmReward: 1,
    expiresAt: st.gameMs + 1e9 };
  RIFT.sealRift();
  assert.equal(st.riftEmber, 0, '封印不发余烬');
  assert.equal(st.activeRift, null, '封印后裂隙闭合');
  const src = read('src/modules/rift.js');
  const grant = src.slice(src.indexOf('function grantRiftRewards'), src.indexOf('export function sealRift'));
  assert.doesNotMatch(grant, /riftEmber/, '封印/拥抱结算不得写余烬');
  const delve = src.slice(src.indexOf('function finishRiftExpedition'), src.indexOf('function settleRiftExpedition'));
  assert.doesNotMatch(delve, /riftEmber/, '深入结算不得写余烬');
  assert.doesNotMatch(read('src/data/balance.js'), /emberSeal:/, '旧裂隙余烬奖励键应下线');
});

test('A3 余烬价与逐项工期都按游戏天节奏标定（1~5 余烬 / 1.0~2.0 天）', () => {
  base({ riftEmber: 0 });
  assert.equal(RIFT.riftUpgradeCost('sentinel'), 1, '首级裂隙强化 1 余烬');
  assert.equal(RIFT.riftUpgradeCost('auto_purify'), 5, '最贵项 5 余烬，不再 1200');
  assert.equal(RDATA.relicEmberCost('tome'), 1, '首级遗物 1 余烬，不再 15');
  assert.equal(TRACKS.workDays('rift', 0), 1.0);
  assert.equal(TRACKS.workDays('rift', 2), 2.0);
  assert.equal(TRACKS.workDays('relic', 0), 1.5);
  assert.equal(TRACKS.workDays('relic', 4), 3.5);
});

test('A4 原裂隙余烬乘区改作用于赛车胜出（无死数据）', () => {
  const src = read('src/modules/racing.js');
  assert.match(src, /t\.emberPerWin \* emberMul\(\)/, '回响/政策/井喷/虚空锚应仍有效');
  assert.equal(typeof RIFT.emberMul(), 'number');
});

test('A5 裂隙强化与遗物按类递进揭示，未揭示类别直调也买不到', () => {
  const st = base();
  assert.deepEqual(TRACKS.visibleItems('rift', st), ['sentinel', 'lens', 'charm']);
  assert.deepEqual(TRACKS.visibleItems('relic', st), ['tome', 'prayer']);
  assert.equal(RIFT.buyRiftUpgrade('auto_seal').ok, false, '裂隙第二类未揭示');
  assert.equal(RELICS.buyRelic('compass').ok, false, '遗物第二类未揭示');
  st.riftUpgrades = { sentinel: 1 };
  assert.ok(TRACKS.visibleItems('rift', st).includes('auto_seal'), '完成第一类任一项即揭示第二类');
  assert.ok(!TRACKS.visibleItems('rift', st).includes('echo'), '不会一次跳到第三类');
});

test('A6 每个升级项各自一段工期，不是整组共享一个计时', () => {
  const st = base();
  assert.equal(RIFT.buyRiftUpgrade('sentinel').ok, true);
  assert.equal(RIFT.buyRiftUpgrade('lens').ok, true);
  assert.equal(RIFT.buyRiftUpgrade('charm').ok, true);
  assert.equal(Object.keys(st.abyssWork.rift).length, 3, '三项三条独立工期');
  assert.notStrictEqual(st.abyssWork.rift.sentinel, st.abyssWork.rift.lens, '不是同一条记录');
  assert.equal(RIFT.buyRiftUpgrade('sentinel').ok, false, '工期中不可重复购买');
  st.gameMs += MS_PER_DAY * 1.0;
  WORK.stepAbyssWork(0, st);
  assert.equal(st.riftUpgrades.sentinel, 1);
  assert.equal(st.riftUpgrades.lens, 1);
  assert.equal(st.riftUpgrades.charm, 1);
  assert.equal(Object.keys(st.abyssWork.rift).length, 0, '结算后清工期');
  assert.ok(TRACKS.visibleItems('rift', st).includes('auto_seal'), '到点生效才揭示下一类');
});

test('A7 遗物同样按类揭示 + 逐项工期结算', () => {
  const st = base({ dm: 1000 });
  const r = RELICS.buyRelic('tome');
  assert.equal(r.ok, true, `购买应成功：${JSON.stringify(r)}`);
  assert.equal(r.days, 1.5, '遗物首级 1.5 游戏天');
  assert.equal(st.relics.tome || 0, 0, '工期未到点等级不生效');
  st.gameMs += MS_PER_DAY * 1.5;
  WORK.stepAbyssWork(0, st);
  assert.equal(st.relics.tome, 1);
  assert.ok(TRACKS.visibleItems('relic', st).includes('compass'), '完成第一类即揭示第二类');
});

test('A8 暂停（gameMs 冻结）时工期不推进，且计时字段不进绝对时钟清单', () => {
  const st = base();
  RIFT.buyRiftUpgrade('sentinel');
  for (let i = 0; i < 20; i++) WORK.stepAbyssWork(600, st);
  assert.equal(st.riftUpgrades.sentinel || 0, 0, 'dt 再大也不推进');
  st.gameMs += MS_PER_DAY * 1.0;
  WORK.stepAbyssWork(0, st);
  assert.equal(st.riftUpgrades.sentinel, 1, '游戏时钟推进后才结算');
  const schema = read('src/core/stateSchema.js');
  const block = schema.slice(schema.indexOf('ABSOLUTE_CLOCK_PATHS'), schema.indexOf('PROJECT_CLOCK_FIELDS'));
  assert.doesNotMatch(block, /abyssWork/, '逐项工期不得按真实暂停时长顺延');
});

test('A9 旧档余烬按 10:1 折算并封顶 5，迁移幂等', () => {
  let stored = JSON.stringify({ ...defaultState(), riftEmber: 162 });
  globalThis.localStorage = { getItem: () => stored, setItem() {}, removeItem() {}, clear() {} };
  const out = load();
  assert.equal(out.riftEmber, 5, '旧档 162 → 5，避免前期一次买穿全部强化');
  assert.equal(out._emberV522, true);
  stored = JSON.stringify(out);
  assert.equal(load().riftEmber, 5, '二次加载不重复折算');
  globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, clear() {} };
});

test('A10 政策冷却倒计时整行下线，冷却门禁本身保留', () => {
  const src = read('src/modules/policies.js');
  assert.doesNotMatch(src, /距上次选择还需/, '顶部倒计时文案应删除');
  assert.doesNotMatch(src, /约 .*年/, '不应再拼年数换算');
  assert.match(src, /policyPickCooldown\(\)/, '选择冷却门禁仍在');
  assert.match(src, /kind === 'wait' \? '冷却中'/, '冷却只由卡面角标表达');
});

test('A11 深渊页三栏子页签（v5.3.3 遗物并入总览）+ 旧「深渊裂隙」标题下线', () => {
  const html = read('index.html');
  assert.match(html, /id="abyss-subtabs"/, '子页签条应挂载');
  for (const id of ['overview', 'race', 'rift']) {
    assert.match(html, new RegExp(`data-abyss-subtab="${id}"`), `缺少 ${id} 分栏`);
  }
  assert.ok(!html.includes('data-abyss-subtab="relics"'), '遗物子页签应撤掉');
  assert.match(html, /data-abyss-subtab="overview"[\s\S]*?id="relics-panel"[\s\S]*?data-abyss-subtab="race"/, '遗物面板应并入总览');
  assert.ok(!html.includes('data-abyss-subtab="probe"'), '「探采」子页签应撤掉');
  assert.doesNotMatch(html, /id="abyss-rift-title"/, '旧标题应删除');
  const src = read('src/modules/rift.js');
  assert.match(src, /export function setupAbyssSubTabs/, '子页签装配入口应在裂隙模块');
  assert.match(src, /abyssSubTab = t\.dataset\.abyssSubtab/, '切换应改模块内活动页');
});
