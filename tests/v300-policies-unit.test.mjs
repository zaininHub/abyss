// v5.2.11 单测：周期政策（12 组 / 36 项，现役玩法锚点 + 章/资产双轴门槛 + 组间冷却 + 改选成本）
import assert from 'node:assert';
import test from 'node:test';

global.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, clear() {} };
global.window = { addEventListener() {} };

const { S } = await import('../src/state.js');
const pol = await import('../src/data/policies.js');

function setup(extra = {}) {
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, {
    chapter: '7', prestige: 0, projectsDone: 999, policies: {}, policyRerolls: {},
    abyssEcho: 0, devotion: 10, faith: 100, riftEmber: 10, vs: 5, pt: 100,
    religion: { unlocked: true, temple: 5, orgs: { xuanmen: { lv: 1 } } },
    resDiscovered: { faith: true }, _riftSeen: true, riftsSealed: 1,
    tech: { deep_space: true }, resonance: { enabled: true },
    ai: { assistants: 1 }, pets: { a: 1 }, mirror: { meritTotal: 10, techs: {} },
    racing: { totalRaces: 2 }, abyssWork: { rift: { sentinel: {} }, relic: {} },
    delve: { unlocked: true, depth: 1 }, policyPickDay: -1, paused: false,
  }, extra);
  return S;
}

test('v5.2.11：12 组 / 36 项，组 id 与章号升序不重复', () => {
  assert.equal(pol.POLICY_GROUPS.length, 12);
  assert.equal(pol.POLICY_GROUPS.reduce((n, g) => n + g.policies.length, 0), 36);
  assert.equal(new Set(pol.POLICY_GROUPS.map(g => g.id)).size, 12);
  const chapters = pol.POLICY_GROUPS.map(g => g.chapter);
  assert.deepEqual(chapters, [...chapters].sort((a, b) => a - b));
});

test('政策未到第 3 章 → 空集；第 3 章只开开局方略 / 圣所条例', () => {
  setup({ chapter: '2' });
  assert.deepEqual(pol.policyOpenGroups().map(g => g.id), []);
  setup({ chapter: '3' });
  assert.deepEqual(pol.policyOpenGroups().map(g => g.id), ['route', 'faith']);
});

test('v5.2.11：逐章累加（3→4→5→6→7→8→10→11→12）', () => {
  const count = (ch) => { setup({ chapter: String(ch) }); return pol.policyOpenGroups().length; };
  assert.equal(count(3), 2);
  assert.equal(count(4), 4);
  assert.equal(count(5), 7);
  assert.equal(count(6), 8);
  assert.equal(count(7), 9);
  assert.equal(count(8), 10);
  assert.equal(count(10), 11);
  assert.equal(count(11), 12);
  assert.equal(count(12), 12);
});

test('资产轴：章节到了但资产不足仍锁（prestige 高也不放行）', () => {
  setup({ chapter: '7', prestige: 999, projectsDone: 0, religion: { unlocked: false, temple: 0, orgs: {} },
    tech: {}, resonance: { enabled: false }, ai: { assistants: 0 }, pets: {}, mirror: { meritTotal: 0, techs: {} },
    racing: { totalRaces: 0 }, abyssWork: { rift: {}, relic: {} }, delve: { unlocked: false },
    resDiscovered: {}, _riftSeen: false, riftsSealed: 0, riftEmber: 0 });
  assert.deepEqual(pol.policyOpenGroups().map(g => g.id), []);
});

test('v5.3.1：章节/资产双轴保留，但不再向玩家展示 hint 文案', () => {
  for (const g of pol.POLICY_GROUPS) {
    assert.ok(Number.isInteger(g.chapter) && g.chapter >= 3, `${g.id} 缺 chapter`);
    assert.equal(g.hint, undefined, `${g.id} 不应再有 hint 文案`);
  }
});

test('第 11 章前不许出现 delve 效果键（深潜未开，policyMult 恒 1 = 死政策）', () => {
  for (const g of pol.POLICY_GROUPS) {
    if (g.chapter >= 11) continue;
    for (const p of g.policies) assert.ok(!('delve' in p.effect), `${g.id}/${p.id} 提前写 delve`);
  }
});

test('每组在其章节下限时，全部效果键都真能生效且幅度与数据一致', () => {
  for (const g of pol.POLICY_GROUPS) {
    for (const p of g.policies) {
      setup({ chapter: String(g.chapter), policies: { [g.id]: { id: p.id, lv: 1 } } });
      for (const k of Object.keys(p.effect)) {
        const v = pol.policyMult(k);
        assert.notEqual(v, 1, `${p.id}/${k} 在第 ${g.chapter} 章恒为 1（死效果）`);
        assert.ok(Math.abs(v - (1 + p.effect[k])) < 1e-9, `${p.id}/${k} 幅度不符：${v}`);
      }
    }
  }
});

test('效果键只落在已有消费点；描述同时含 + 与 -（正负成对）', () => {
  const allowed = new Set(['ep', 'global', 'thread', 'recruit', 'collab', 'faith', 'devotion', 'ember', 'delve']);
  for (const g of pol.POLICY_GROUPS) {
    for (const p of g.policies) {
      for (const k of Object.keys(p.effect)) assert.ok(allowed.has(k), `${p.id} 使用未消费键 ${k}`);
      assert.ok(p.desc.includes('-') || p.desc.includes('成本 +'), `${p.id} 缺代价说明（招募成本上涨也算代价）`);
    }
  }
});

test('未解锁资源卡片标注：未见过裂隙时余烬项被标「暂不生效」', () => {
  setup({ _riftSeen: false, riftsSealed: 0, riftEmber: 0 });
  const p = pol.groupByName('rift_law').policies.find(x => x.id === 'rift_awe');
  assert.deepEqual(pol.policyDeadKeys(p), ['ember']);
  setup({ _riftSeen: true });
  assert.deepEqual(pol.policyDeadKeys(p), []);
});

test('改选成本不再有立誓/中立差价：1 × 2^n', () => {
  setup({ policyRerolls: {} });
  assert.equal(pol.policyRerollCost('route'), 1);
  setup({ policyRerolls: { route: 1 } });
  assert.equal(pol.policyRerollCost('route'), 2);
  setup({ policyRerolls: { route: 2 } });
  assert.equal(pol.policyRerollCost('route'), 4);
});

const { MS_PER_DAY } = await import('../src/core/time.js');
const { selectPolicy } = await import('../src/modules/policies.js');

test('组间冷却：距上次不足 365 游戏天→冷却，满一年放行', () => {
  setup({ policyPickDay: 350 });
  S.runStartedAt = Date.now() - 400 * MS_PER_DAY;
  assert.equal(pol.policyPickCooldown().active, true);
  assert.equal(pol.policyPickCooldown().remain, 315);
  S.policyPickDay = 35;
  assert.equal(pol.policyPickCooldown().active, false);
});

test('选定第一组后第二组立即被拦下，满一年后才可选', () => {
  setup({ chapter: '7' });
  S.runStartedAt = Date.now() - 400 * MS_PER_DAY;
  S.policyPickDay = -1;
  assert.equal(selectPolicy('route', 'order_route').ok, true);
  assert.ok(Math.abs(S.policyPickDay - 400) < 0.01);
  const r = selectPolicy('faith', 'ascetic');
  assert.equal(r.ok, false);
  assert.match(r.reason, /还需 \d+ 天/);
  assert.equal(pol.hasPendingPolicy(), false, '冷却中不挂待选感叹号');
  S.runStartedAt = Date.now() - 800 * MS_PER_DAY;
  assert.equal(selectPolicy('faith', 'ascetic').ok, true);
});

test('内容下线守卫：旧路线/立誓/中立文案不再出现在政策数据或面板', async () => {
  const { readFileSync } = await import('fs');
  const data = readFileSync(new URL('../src/data/policies.js', import.meta.url), 'utf8');
  const panel = readFileSync(new URL('../src/modules/policies.js', import.meta.url), 'utf8');
  for (const src of [data, panel]) {
    assert.doesNotMatch(src, /立誓|中立|晋升后重选|路线深化|值守纪律|长夜纪律|补给纪律/);
  }
});
