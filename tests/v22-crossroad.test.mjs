// v5.2.11：岔路口三选一立誓与三条故事线分支整体下线——本文件改为「下线守卫」测试。
// 保留数据层表（crossroadBuildings 仍是 35 栋建筑表的一部分，避免动建筑总数/存档结构），
// 但验证：① 旧档一律迁回 default + inactive + 不合成定向建筑；② 玩家入口/购买钩子/状态机全部移除；
// ③ loadStoryline 仅剩启动幂等链 1 处；④ 恒默认线后线专属数值入口不再是消费点。
import assert from 'node:assert';

global.document = { getElementById: () => null, createElement: () => ({ style: {}, classList: { add(){}, remove(){} } }), body: { classList: { add(){}, remove(){} } }, addEventListener(){} };
global.window = { addEventListener(){} };
global.performance = { now: () => Date.now() };

let pass = 0, fail = 0, red = [];
const tests = [];
function t(name, fn) { tests.push([name, fn]); }

const { BALANCE } = await import('../src/data/balance.js');
const { getAllBuildings } = await import('../src/data/buildings.js');

let fixtureSeq = 0;
async function loadWithSave(raw) {
  global.localStorage = raw === null
    ? { getItem: () => null, setItem() {}, removeItem() {} }
    : { getItem: () => raw, setItem() {}, removeItem() {} };
  const mod = await import(`../src/state.js?fx=${++fixtureSeq}`);
  return mod;
}
const v4Save = (over) => JSON.stringify({
  _version: 4, ep: 5000, rp: 200, chapter: '1', storyline: 'default',
  tech: {}, buildings: {}, unlockedBuildings: {}, buildingOverflow: {},
  epOverflowTotal: 0, _overflowRpAcc: 0, _v21Migrated: true,
  storylinesCompleted: [], lastSeen: Date.now(), ...over,
});

console.log('[1] 数据层表保留（存档结构兼容）');
t('crossroadBuildings 仍是 3 栋（cat X / cap 1 / fx:null），保留仅为兼容建筑表与旧档结构', () => {
  const C = BALANCE.crossroadBuildings;
  assert.equal(C.length, 3);
  const byId = Object.fromEntries(C.map(b => [b.id, b]));
  for (const id of ['order_pillar', 'abyss_anchor', 'faith_shrine']) {
    const b = byId[id];
    assert.ok(b, `缺 ${id}`);
    assert.equal(b.cat, 'X');
    assert.equal(b.cap, 1);
    assert.ok(!b.fx, '定向建筑无数值效果');
  }
});
t('线映射双射仍在（数据层兼容，玩法已不消费）且 getAllBuildings 仍 35 栋', () => {
  assert.deepEqual(BALANCE.crossroadToLine, { order_pillar: 'line_order', abyss_anchor: 'line_abyss', faith_shrine: 'line_faith' });
  assert.deepEqual(BALANCE.lineToCrossroad, { line_order: 'order_pillar', line_abyss: 'abyss_anchor', line_faith: 'faith_shrine' });
  assert.equal(getAllBuildings().length, 35);
});

console.log('[2] 旧档一律迁回默认线（无版本分支）');
t('SAVE_VERSION === 6；新档 crossroad inactive / storyline default', async () => {
  const { SAVE_VERSION, S } = await loadWithSave(null);
  assert.equal(SAVE_VERSION, 6);
  assert.equal(S._version, 6);
  assert.equal(S.storyline, 'default');
  assert.equal(S.crossroad, 'inactive');
  assert.equal(S.crossroadLockedBy, null);
  assert.equal(S.vowPolicyBoost, false);
  assert.deepEqual(S.familyUpgrades, {});
});
t('v4 已选线档（line_faith）→ default + inactive，不合成 faith_shrine，保留 familyUpgrades', async () => {
  const { S } = await loadWithSave(v4Save({ storyline: 'line_faith', chapter: '6C', familyUpgrades: { D: 2 } }));
  assert.equal(S._version, 6);
  assert.equal(S.storyline, 'default', 'storyline 必须迁回 default');
  assert.equal(S.crossroad, 'inactive');
  assert.equal(S.crossroadLockedBy, null);
  assert.equal(S.buildings.faith_shrine, undefined, '不得合成定向建筑');
  assert.deepEqual(S.familyUpgrades, { D: 2 }, 'familyUpgrades 跨版本保留');
});
t('v4 default+ch≥5 → 仍 inactive（open 态已下线）', async () => {
  const { S } = await loadWithSave(v4Save({ chapter: '5' }));
  assert.equal(S.crossroad, 'inactive');
  assert.equal(S.buildings.order_pillar, undefined);
});
t('v3 旧档（line_order）→ v21 迁移照跑，但岔路口归零', async () => {
  const raw = JSON.stringify({
    _version: 3, ep: 5000, chapter: '6A', storyline: 'line_order',
    tech: { warmup: true, speed2: true }, storylinesCompleted: [], lastSeen: Date.now(),
  });
  const { S } = await loadWithSave(raw);
  assert.equal(S._version, 6);
  assert.equal(S._v21Migrated, true);
  assert.equal(S.buildings.warmup_node, 5, 'v21 迁移照跑');
  assert.equal(S.buildings.double_workshop, 4, 'v21 迁移照跑');
  assert.equal(S.storyline, 'default');
  assert.equal(S.crossroad, 'inactive');
  assert.equal(S.buildings.order_pillar, undefined);
});
t('v6 已选线存档（line_abyss + locked + 定向建筑）读取后也归零（幂等兜底）', async () => {
  const raw = JSON.stringify({
    _version: 6, ep: 5000, chapter: '12', storyline: 'line_abyss',
    tech: {}, buildings: { abyss_anchor: 1, quantum_pool: 7 }, unlockedBuildings: { abyss_anchor: true },
    crossroad: 'locked', crossroadLockedBy: 'abyss_anchor', vowPolicyBoost: true,
    familyUpgrades: { D: 2 }, _v22Migrated: true, storylinesCompleted: [], lastSeen: Date.now(),
  });
  const { S } = await loadWithSave(raw);
  assert.equal(S.storyline, 'default');
  assert.equal(S.crossroad, 'inactive');
  assert.equal(S.crossroadLockedBy, null);
  assert.equal(S.vowPolicyBoost, false);
  assert.equal(S.buildings.abyss_anchor, undefined, '定向建筑被移除');
  assert.equal(S.buildings.quantum_pool, 7, '其它建筑不动');
  assert.deepEqual(S.familyUpgrades, { D: 2 });
});
t('幂等双跑：同一存档读两次字段完全一致', async () => {
  const raw = v4Save({ storyline: 'line_abyss', chapter: '6B', buildings: { abyss_anchor: 1 } });
  const a = await loadWithSave(raw);
  const b = await loadWithSave(raw);
  for (const k of ['crossroad', 'crossroadLockedBy', 'storyline', 'vowPolicyBoost', 'familyUpgrades', 'chapter']) {
    assert.deepEqual(a.S[k], b.S[k], `${k} 双跑不一致`);
  }
  assert.deepEqual(a.S.buildings, b.S.buildings, 'buildings 双跑不一致');
});

for (const [name, fn] of tests) {
  try { await fn(); pass++; console.log('  ✓ ' + name); }
  catch (e) { fail++; red.push(name); console.log('  ✗ ' + name + ' :: ' + e.message); }
}

console.log('[3] 源码级下线守卫');
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const SRC_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
function walkJs(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const fp = join(dir, name);
    if (statSync(fp).isDirectory()) out.push(...walkJs(fp));
    else if (name.endsWith('.js')) out.push(fp);
  }
  return out;
}
const srcText = Object.fromEntries(walkJs(SRC_DIR).map(f => [f, readFileSync(f, 'utf8')]));

const guardTests = [];
function g(name, fn) { guardTests.push([name, fn]); }
g('玩家入口归零：index.html 无 crossroad-list / crossroad-title / 三选一立誓文案', () => {
  const html = readFileSync(join(SRC_DIR, '..', 'index.html'), 'utf8');
  assert.ok(!html.includes('id="crossroad-list"'), 'crossroad-list 容器仍在');
  assert.ok(!html.includes('id="crossroad-title"'), 'crossroad-title 仍在');
  assert.ok(!html.includes('三选一立誓'), '三选一立誓文案仍在');
  assert.ok(html.includes('id="family-upgrade-list"'), 'family-upgrade-list 应保留');
});
g('购买钩子与渲染归零：shop.js 无 buyCrossroadBuilding / renderCrossroadBuildings / data-crossroad', () => {
  const s = srcText[join(SRC_DIR, 'modules', 'shop.js')];
  for (const pat of ['buyCrossroadBuilding', 'renderCrossroadBuildings', 'data-crossroad', 'CROSSROAD_BUILDINGS', 'crossroadById', 'crossroadOwned']) {
    assert.ok(!s.includes(pat), `shop.js 残留 ${pat}`);
  }
});
g('状态机归零：main.js 无 updateCrossroad / crossroad-list 渲染 / 立誓叙事', () => {
  const s = srcText[join(SRC_DIR, 'main.js')];
  for (const pat of ['updateCrossroad', 'crossroad-list', 'crossroad-title', 'renderCrossroadBuildings', '立誓建筑', '三选一']) {
    assert.ok(!s.includes(pat), `main.js 残留 ${pat}`);
  }
  assert.ok(s.includes("S.storyline = 'default'"), '缺启动归零迁移');
});
g('帧系统归零：frameSystems.js 无 crossroad 系统 / updateCrossroad 注入', () => {
  const s = srcText[join(SRC_DIR, 'systems', 'frameSystems.js')];
  assert.ok(!s.includes('updateCrossroad'), 'frameSystems 残留 updateCrossroad');
  assert.ok(!s.includes("'crossroad'"), 'frameSystems 残留 crossroad 系统 id');
});
g('门禁归零：access.js 无 shop.crossroad，chapterUnlocks 无岔路口解锁', () => {
  assert.ok(!srcText[join(SRC_DIR, 'core', 'access.js')].includes('shop.crossroad'), 'access 残留 shop.crossroad');
  assert.ok(!srcText[join(SRC_DIR, 'data', 'chapterUnlocks.js')].includes("id: 'crossroad'"), 'chapterUnlocks 残留岔路口');
});
g('loadStoryline 调用点全库恰 1 处：仅 main.ensureStorylineRuntime 启动幂等链', () => {
  const hits = [];
  for (const [f, txt] of Object.entries(srcText)) {
    if (f.endsWith('storylineManager.js')) continue;
    for (const line of txt.split('\n')) {
      if (line.trimStart().startsWith('//')) continue;
      if (line.includes('loadStoryline(')) hits.push(`${f.split('/src/')[1] || f}: ${line.trim().slice(0, 80)}`);
    }
  }
  assert.equal(hits.length, 1, `应恰 1 处，实际 ${hits.length} 处：\n${hits.join('\n')}`);
  assert.ok(hits[0].includes('main.js'), '唯一调用点应在 main.js');
});
g('线专属数值入口归零：economy/faithChronicle/religions 无 S.storyline 硬编码 ×2 加成', () => {
  for (const rel of [['modules', 'economy.js'], ['modules', 'faithChronicle.js'], ['modules', 'religions.js']]) {
    const s = srcText[join(SRC_DIR, rel[0], rel[1])];
    assert.ok(!/S\.storyline\s*===\s*'line_/.test(s), `${rel[1]} 残留线专属硬编码`);
  }
});
g('progression 线专属特殊任务归零', () => {
  const s = srcText[join(SRC_DIR, 'modules', 'progression.js')];
  for (const pat of ['sp_order_protocol', 'sp_abyss_gaze', 'sp_faith_mission']) {
    assert.ok(!s.includes(pat), `progression 残留 ${pat}`);
  }
});
g('成就 / Wiki 线专属内容归零', () => {
  assert.ok(!srcText[join(SRC_DIR, 'data', 'achievements.js')].includes("id: 'crossroad'"), '成就残留 crossroad');
  const wiki = srcText[join(SRC_DIR, 'data', 'wiki.js')];
  assert.ok(!wiki.includes('立誓流派'), 'wiki 残留立誓流派');
  assert.ok(!wiki.includes('中立流派'), 'wiki 残留中立流派');
});
for (const [name, fn] of guardTests) {
  try { await fn(); pass++; console.log('  ✓ ' + name); }
  catch (e) { fail++; red.push(name); console.log('  ✗ ' + name + ' :: ' + e.message); }
}

console.log(`\n结果: ${pass} 通过, ${fail} 失败`);
if (fail > 0) { console.log('失败项:', red.join(' | ')); process.exit(1); }
