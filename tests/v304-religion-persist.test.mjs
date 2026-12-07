// v3.0.3 后续反馈⑥回归：晋升（doPrestige）后宗教结构完整保留
// v4.8.12 反馈③：FP/PT/DM 改为本局资源（晋升清零）；圣所转化默认关闭——宗教等级/虔诚/超验仍跨局保留。
import assert from 'node:assert';
import test from 'node:test';

global.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, clear() {} };
global.window = { addEventListener() {} };

const { S } = await import('../src/state.js');
const pg = await import('../src/modules/prestige.js');

function setup() {
  Object.assign(S, {
    ep: 1e9, allTimeEp: 1e9, runEarned: 1e12, rp: 5000, es: 100, dm: 999, faith: 1e6, pt: 5000,
    prestige: 1, prestigePoints: 1, abyssEcho: 0, reincarned: 0, achievements: { v_first: 1 },
    upgrades: { scribble: 3 }, tech: { ai_core: true }, focusLevel: 2, projects: [], cultists: [],
    wageState: { state: 'ok' }, corruption: 0,
    delve: { depth: 5, active: false, unlocked: true, up: { diver: 2 } },
    religion: { unlocked: true, branch: 'sun', sun: true, seal: 4, temple: 6, oracle: 2, crusade: 1, templeOff: false },
    devotion: 120, transcend: 2,
    riftEmber: 300, riftsSealed: 3, bazaar: { unlocked: true, trades: 12 }, resDiscovered: { ep: true, es: true, faith: true, rp: true },
    storylinesCompleted: [], storyline: 'line_order', collapsed: false, _collapseAt: 0, _collapseChoicePending: false,
    policies: {}, policyRuns: [], relicLegacy: {}, chapters: 9, expeditions: [], cosMoS: undefined,
    moduleUnlocks: { reincarn: true, bazaar: true }, // v3.12.0 反馈⑬：夹具模拟已买断模块
  });
}

function assertReligionIntact(tag) {
  const r = S.religion;
  assert.ok(r && r.unlocked === true, `${tag}: religion.unlocked 保留`);
  assert.equal(r.branch, 'sun', `${tag}: 分支保留`);
  assert.equal(r.seal, 4, `${tag}: 圣印等级保留`);
  assert.equal(r.temple, 6, `${tag}: 圣所等级保留`);
  assert.equal(r.oracle, 2, `${tag}: 神谕塔保留`);
  assert.equal(r.crusade, 1, `${tag}: 圣战军保留`);
  assert.equal(S.devotion, 120, `${tag}: 虔诚保留`);
  assert.equal(S.transcend, 2, `${tag}: 超验层级保留`);
}

test('doPrestige 后宗教结构保留，但 FP/PT/DM 清零且圣所默认关闭', () => {
  setup();
  const rand = Math.random;
  Math.random = () => 0.5; // 关掉 10% 随机信仰，保证 FP 归零断言确定
  let r;
  try { r = pg.doPrestige('legacy'); } finally { Math.random = rand; }
  assert.ok(r.gain >= 1);
  assertReligionIntact('prestige');
  assert.equal(S.faith, 0, 'v4.8.12：FP 不携带到下一章节');
  assert.equal(S.pt, 0, 'v4.8.12：PT 不携带到下一章节');
  assert.equal(S.dm, 0, 'v4.8.12：DM 不携带到下一章节');
  assert.equal(S.religion.templeOff, true, 'v4.8.12：圣所（EP→FP 转化）晋升后默认关闭');
});

// v4.2.X：轮回已移除——原「doReincarn 后宗教保留」用例并入上面的 doPrestige 用例。
