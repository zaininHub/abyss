import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.localStorage = {
  _d: {}, getItem(k) { return this._d[k] ?? null; },
  setItem(k, v) { this._d[k] = String(v); }, removeItem(k) { delete this._d[k]; },
};
globalThis.window = { addEventListener() {} };
globalThis.requestAnimationFrame = () => {};

const { S, defaultState } = await import('../src/state.js');
const AI = await import('../src/modules/ai.js');
const { V21_BUILDINGS } = await import('../src/data/buildings.js');
const { RIVALRY } = await import('../src/data/faithBuildings.js');
const { ensureChron, feedChips, chipMult } = await import('../src/modules/faithChronicle.js');

function resetAI(over = {}) {
  Object.assign(S, {
    tech: { ai_core: true, auto_tech: true },
    ep: 1e12, rp: 1e9, es: 0, dm: 0, pt: 0, faith: 0,
    allTimeEp: 1e12, upgrades: {}, buildings: {}, milesDone: {}, rpTheories: {},
    cultists: [{ id: 1, name: '夹具线程', output: 10, mood: '正常', moodTimer: 60,
      level: 1, xp: 0, leader: false, boundTo: null }],
    projects: [], unlockedBuildings: {}, corruption: 0,
    delve: { up: {} }, relics: {}, policies: {},
  });
  const firstBld = V21_BUILDINGS.find(b => b.via !== 'upgrade');
  if (firstBld) S.unlockedBuildings[firstBld.id] = true;
  Object.assign(S.ai, {
    feedTimer: null,
    autoUpgrade: false, autoHire: false, autoClaim: false,
    autoBuild: false, autoTech: false,
    autoBuildUnlocked: true,
    reserve: 0.1, timer: 0, assistants: 0,
    crew: {}, actionCounts: {}, _stallWarnAt: 0,
  }, over);
}

test('v551-1 供奉换算降低：每 4 点忠诚 = 1 × chipMult 对抗值', () => {
  assert.equal(RIVALRY.loyaltyPerChip, 4, '供奉换算常量');
  const st = defaultState();
  for (const k of Object.keys(st)) S[k] = st[k];
  S.chapter = '6';
  S.religion.unlocked = true;
  const chron = ensureChron();
  chron.lines.zhongtu = {
    days: 999, pages: 3, nextAt: 0, eraState: 'active', eraIdx: 0,
    steps: { era1: { s1: 'pending', s2: 'pending' } }, lastCh: 4, gateMet: true, ann: 4,
    org: 'xuanmen'
  };
  S.religion.buildings.xuelang = { lv: 1, startedAt: null };
  S.religion.orgs.xuanmen = { lv: 0, startedAt: null, chips: 0, wins: 0, epBonus: 0, loyalty: 100 };
  const mult = chipMult('xuanmen'); // 1.1
  const r = feedChips('xuanmen', 'all');
  assert.equal(r.ok, true);
  assert.equal(r.cost, 100);
  assert.ok(Math.abs(S.religion.orgs.xuanmen.chips - 100 * mult / 4) < 1e-9, '100 忠诚 → 25×1.1 对抗');
  assert.ok(Math.abs(S.religion.orgs.xuanmen.chips - 27.5) < 1e-9);
});

test('v551-2 自动领取占编上限 1 名助手，但不受决策周期限制：完成后立即领取全部待领任务', () => {
  resetAI({ assistants: 5 });
  AI.setAiSwitch('autoClaim', true);
  AI.setCrew('claim', 3);
  assert.equal(AI.crewOf('claim'), 1, '自动领取最多绑定 1 名助手');
  S.projects = [
    { status: 'pending', name: '任务甲', reward: { kind: 'ep', amount: 1 } },
    { status: 'pending', name: '任务乙', reward: { kind: 'ep', amount: 1 } },
  ];
  // timer=0：不等待 150s 决策周期；占编只有 1 也不限制领取数量
  assert.equal(AI.tickAI(0), true, '完成后立即触发领取');
  assert.equal(S.projects.filter(p => p.status === 'claimed').length, 2, '1 名助手也领走全部 pending');
  assert.equal(AI.actionCounts().claim, 2, '台账记录领取数');
});

test('v551-3 自动领取关闭时不会抢先领取，其他动作仍受决策周期限制', () => {
  resetAI({ assistants: 5 });
  S.projects = [
    { status: 'pending', name: '任务甲', reward: { kind: 'ep', amount: 1 } },
  ];
  assert.equal(AI.tickAI(0), false, '未开启自动领取不领');
  assert.equal(S.projects[0].status, 'pending');
  AI.setAiSwitch('autoHire', true);
  AI.setCrew('hire', 1);
  const before = S.cultists.length;
  assert.equal(AI.tickAI(0), false, '自动招募未到决策周期不执行');
  assert.equal(S.cultists.length, before);
});
