// v5.7（用户 12-18 第 28 轮反馈）：
// ① 每档赛车最多 5 台，进度条只在参赛时显示；② 研究全满不再刷理论推演任务；
// ③ 宗室对决写入主日志；④ 星资源在跃迁解锁前折算燃料；⑤ 独立兵营页并清理星球大战顶栏。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, clear() {} };
globalThis.window = { addEventListener() {} };
globalThis.document = { getElementById: () => null, createElement: () => ({ style: {}, classList: { add() {}, remove() {} } }), body: { classList: { add() {}, remove() {} } }, addEventListener() {} };
globalThis.requestAnimationFrame = () => {};

const read = rel => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const { S, defaultState } = await import('../src/state.js');
const { BALANCE } = await import('../src/data/balance.js');
const { RACE } = await import('../src/data/racing.js');
const { RIVALRY } = await import('../src/data/faithBuildings.js');
const projects = await import('../src/modules/projects.js');
const { addStarRes, barrackSectionHtml } = await import('../src/modules/expedition.js');
const FC = await import('../src/modules/faithChronicle.js');
const { ledgerFlush } = await import('../src/core/flowEngine.js');

function fresh(extra = {}) {
  const d = defaultState();
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, d, extra);
  ledgerFlush();
  return S;
}

test('v562-1 每档赛车上限 5 台，进度条只在参赛时显示', () => {
  assert.equal(RACE.carCap, 5);
  const racing = read('src/modules/racing.js');
  const panel = read('src/modules/racingPanel.js');
  assert.match(racing, />= RACE\.carCap/, '购车逻辑检查上限');
  assert.match(panel, /已满 \$\{RACE\.carCap\}\/\$\{RACE\.carCap\}/, '满 5 台按钮显示已满');
  assert.match(panel, /c\.state === 'racing' && Number\.isFinite\(c\.remainDays\)/, '只有参赛车显示剩余天数');
  assert.match(panel, /const bar = ps\.cars\s*\n?\s*\? gdBar/, '没有参赛车时不显示进度条');
});

test('v562-2 研究全满后不再刷理论推演任务', () => {
  fresh();
  S.chapter = '3';
  S.religion.unlocked = true;
  S.tech = { ai_core: 1, deep_space: 1 };
  S.delve = { unlocked: true };
  S.upgrades = { rp_vault: 1 };
  S.rp = 1000;
  S.rpTheories = {};
  assert.ok(projects.availableResKinds().some(k => k.key === 'rp' && k.metric === 'buy'), '未满级时理论推演仍在候选池');
  for (const u of BALANCE.researchUpgs) S.rpTheories[u.id] = u.cap;
  assert.equal(projects.availableResKinds().some(k => k.key === 'rp' && k.metric === 'buy'), false, '已解锁研究全满后理论推演不再出现');
});

test('v562-3 宗室对决会触发主日志通知', () => {
  fresh({ chapter: '6', religion: { ...defaultState().religion, unlocked: true } });
  FC.ensureChron();
  FC.splitLine('zhongtu', 'xuanmen');
  S.religion.buildings.xuelang.lv = 10;
  S.cultists = [
    { id: 'a', name: '宗室·a', org: 'xuanmen', output: '', mood: '正常' },
    { id: 'b', name: '宗室·b', org: 'xuanmen', output: '', mood: '正常' },
  ];
  S.religion.orgs.xuanmen = { lv: 0, startedAt: null, chips: 100, wins: 0, epBonus: 0, loyalty: 0 };
  S.religion.rivalry.zhongtu = { diff: 300, coolUntil: 0 };
  const oldRandom = Math.random;
  const notes = [];
  FC.setChronNotify((msg, type) => notes.push({ msg, type }));
  Math.random = () => 0.5;
  try {
    const res = FC.duelRivalry('zhongtu', S);
    assert.equal(res.ok, true, res.reason || '');
    S.religion.duty.days += RIVALRY.duelDays;
    FC.stepRivalry(600, S);
    assert.ok(notes.some(n => /对决！/.test(n.msg) && n.type === 'good'), '对决结果进入主日志');
  } finally {
    Math.random = oldRandom;
    FC.setChronNotify(null);
  }
});

test('v562-4 星资源在跃迁解锁前折算为燃料，解锁后入库', () => {
  fresh();
  S.starRes = {};
  S.starCps = 0;
  S.tech = {};
  S.jumpUses = 0;
  S.rpTheories = {};
  addStarRes('stardust', 7);
  assert.equal(S.starRes.stardust, undefined, '未解锁时不入星资源库存');
  assert.equal(S.starCps, 7, '折算为燃料 CPS');
  S.rpTheories.rp_jump = 1;
  addStarRes('stardust', 5);
  assert.equal(S.starRes.stardust, 5, '解锁后正常入库');
  assert.equal(S.starCps, 7, '解锁后不再折算');
  const gacha = read('src/modules/starGacha.js');
  assert.match(gacha, /if \(!relativityComplete\(S\)\) \{ S\.starCps/, '抽卡资源卡同样折算');
});

test('v562-5 兵营独立成页，星球大战总览移除旧标题和兵员行', () => {
  fresh();
  const barrack = barrackSectionHtml();
  assert.match(barrack, /🪖 兵营/);
  assert.match(barrack, /我方兵员/);
  assert.match(barrack, /兵员\/天/);
  const exp = read('src/modules/expedition.js');
  assert.match(exp, /id: 'barrack'/, '存在独立兵营子页签');
  assert.doesNotMatch(exp, /starSectionHead\('🌌 星球大战'\)/, '星球大战顶部标题已删除');
});
