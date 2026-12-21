// v5.0 星际征召 / 星际线程 / 线路：抽卡保底、伪随机复现、线程数控制、线路只加成星际。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, clear() {} };
globalThis.window = { addEventListener() {} };
globalThis.document = { getElementById: () => null, createElement: () => ({ style: {}, classList: { add() {}, remove() {} } }), body: { classList: { add() {}, remove() {} } }, addEventListener() {} };
globalThis.performance = globalThis.performance || { now: () => Date.now() };

const { S, defaultState } = await import('../src/state.js');
const {
  GACHA, drawGacha, defaultGachaState, fiveRateAt, gachaCost,
} = await import('../src/data/gacha.js');
const {
  FIVE_STAR_THREADS, FOUR_STAR_THREADS, STAR_RESOURCE_CARDS, STAR_THREADS, STAR_RESOURCE_CARD_BY_ID,
  starThreadOutput, starThreadDrain,
} = await import('../src/data/starThreads.js');
const { STAR_LINES, STAR_LINE_IDS, lineBonus, lineUpgradeCost, lineSlots } = await import('../src/data/starLines.js');
const { pullStarGacha, upgradeStarThread, gachaPityInfo } = await import('../src/modules/starGacha.js');
const { gachaUnlocked, warLineUnlocked, techLineUnlocked, deathStarRevealed, fleetUnlocked, starState } = await import('../src/modules/starState.js');
const { emptyAlbum, normalizeAlbum, recordAlbum } = await import('../src/data/gachaAlbum.js');
const { starThreadEffectiveOutput, starThreadsUnlocked, assignStarThreadLine, activeStarThreadsInLine, starThreadLine } = await import('../src/modules/starThreads.js');
const E = await import('../src/modules/expedition.js');

function reset(patch = {}) {
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, JSON.parse(JSON.stringify(defaultState())), patch);
}
const src = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('D1 卡池完整性：5★/4★ 线程归属合法线路，3★ 全是资源卡', () => {
  assert.ok(FIVE_STAR_THREADS.length >= 6, '5★ 线程池至少 6 个');
  assert.ok(FOUR_STAR_THREADS.length >= 10, '4★ 线程池至少 10 个');
  for (const t of STAR_THREADS) {
    assert.ok(STAR_LINE_IDS.includes(t.line), `${t.id} 的线路非法`);
    assert.ok(t.rarity === 4 || t.rarity === 5, '线程池只允许 4★/5★');
    assert.ok(t.output > 0 && t.cps > 0, `${t.id} 产出/耗速应为正`);
  }
  for (const c of STAR_RESOURCE_CARDS) assert.equal(c.rarity, undefined, '3★ 资源卡不带 rarity（永不新增线程）');
  assert.ok(Math.abs(GACHA.fiveRate + GACHA.fourRate + 0.855 - 1) < 1e-9);
});

test('D2 伪随机可复现：同一固定种子两次十连结果逐项一致', () => {
  const a = defaultGachaState(20251207);
  const b = defaultGachaState(20251207);
  const ra = drawGacha(a, 10);
  const rb = drawGacha(b, 10);
  assert.deepEqual(ra.map(r => [r.rarity, r.id]), rb.map(r => [r.rarity, r.id]));
  assert.equal(a.seed, b.seed);
  assert.ok(!/Math\.random\s*\(/.test(src('src/data/gacha.js')), '抽卡不得使用 Math.random');
});

test('D3 保底：70 抽硬保底必出 5★；软保底概率递增', () => {
  const g = defaultGachaState(1);
  g.pity5 = GACHA.fiveHardPity - 1;
  const r = drawGacha(g, 1);
  assert.equal(r[0].rarity, 5, '第 70 抽必出 5★');
  assert.equal(g.pity5, 0, '出 5★ 后保底清零');
  assert.ok(fiveRateAt(60) > GACHA.fiveRate, '60 抽起软保底概率高于基础值');
  assert.equal(fiveRateAt(69), 1, '硬保底前一抽概率为 1');
});

test('D4 4★ 保底与十连保底：每 10 抽至少 1 个 4★/5★', () => {
  const g = defaultGachaState(9);
  g.pity4 = GACHA.fourPity - 1;
  const one = drawGacha(g, 1);
  assert.ok(one[0].rarity >= 4, '4★ 保底触发');
  for (let seed = 1; seed <= 40; seed++) {
    const gg = defaultGachaState(seed);
    const ten = drawGacha(gg, 10);
    assert.ok(ten.some(r => r.rarity >= 4), `种子 ${seed} 的十连应有 4★/5★`);
  }
});

test('D5 线程数控制：3★ 永不出线程；单次十连新增线程 ≤10', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const g = defaultGachaState(seed);
    const ten = drawGacha(g, 10);
    assert.ok(ten.filter(r => r.type === 'thread').length <= 10);
    for (const r of ten) {
      if (r.rarity === 3) assert.equal(r.type, 'resource');
      if (r.type === 'thread') assert.ok(r.rarity >= 4);
    }
  }
});

test('D6 抽卡成本：单抽 10 / 十连 90', () => {
  assert.equal(gachaCost(1), 10);
  assert.equal(gachaCost(10), 90);
});

test('D7 线路加成只作用于星际：绝不包含大世界资源键', () => {
  const forbidden = ['ep', 'rp', 'pt', 'dm', 'faith', 'fp', 'ember', 'vs', 'es'];
  for (const line of STAR_LINES) {
    const b = lineBonus(line.id, 5);
    for (const k of forbidden) assert.equal(b[k], undefined, `${line.id} 不得加成 ${k}`);
  }
  assert.ok(lineBonus('explore', 5).cps > 0);
  assert.ok(lineBonus('fleet', 5).power > 0);
  assert.ok(lineBonus('war', 5).income > 0);
  assert.ok(lineBonus('tech', 5).paperCost > 0);
  assert.equal(lineSlots(3), 4, '槽位 = 1 + 线路等级');
  assert.equal(lineUpgradeCost(0), 100);
});

test('D8 EP ×25 / RP ×5：星际探索发射成本显著提高，殖民折扣仍生效', () => {
  reset();
  const moon = E.GALAXIES[0];
  assert.equal(E.galaxyCost(moon).ep, moon.cost.ep * 25);
  assert.equal(E.galaxyCost(moon).rp, moon.cost.rp * 5);
  S.colonies = { moon: true };
  assert.equal(E.galaxyCost(moon).ep, Math.round(moon.cost.ep * 0.1 * 25));
  assert.equal(E.galaxyCost(moon).rp, Math.round(moon.cost.rp * 0.1 * 5));
  S.colonies = {};
});

test('D9 渐进解锁：星核→抽卡 / 8 舰队 / 12 战争 / 16 科技 / 24 死星', () => {
  reset();
  S.starchart = { starCore: 0, gacha: { total: 0 } };
  assert.equal(gachaUnlocked(), false, '没有星核时抽卡不出现');
  S.starchart.starCore = 1;
  assert.equal(gachaUnlocked(), true, '拿到星核后开放抽卡');
  S.starchart.starCore = 0;
  S.starchart.gacha.total = 1;
  assert.equal(gachaUnlocked(), true, '花光星核后已有抽卡记录仍保留入口');
  const at = (n) => {
    S.expeditionsDone = n;
    return [fleetUnlocked(), warLineUnlocked(), techLineUnlocked(), deathStarRevealed()];
  };
  assert.deepEqual(at(7), [false, false, false, false]);
  assert.deepEqual(at(8), [true, false, false, false]);
  assert.deepEqual(at(12), [true, true, false, false]);
  assert.deepEqual(at(16), [true, true, true, false]);
  assert.deepEqual(at(24), [true, true, true, true]);
});

test('D9b 班组「星际」页：有线程才出现', () => {
  reset();
  S.starchart = { threads: {} };
  assert.equal(starThreadsUnlocked(), false);
  S.starchart.threads.st_luke = { lv: 1, dupe: 0, mood: '正常', active: false };
  assert.equal(starThreadsUnlocked(), true);
});

test('D10 模块抽卡：扣星核、线程入池、重复只加共鸣、升级扣 CPS', () => {
  reset({ expeditionsDone: 3, starCps: 1e6 });
  S.starchart = { day: 0, starCore: 100, gacha: { pity5: 0, pity4: 0, total: 0, seed: 12345, owned: {} }, papers: {}, threads: {}, lines: { explore: { lv: 1, points: 0 }, fleet: { lv: 0, points: 0 }, war: { lv: 0, points: 0 }, tech: { lv: 0, points: 0 } } };
  assert.equal(gachaUnlocked(), true);
  const r = pullStarGacha(10);
  assert.equal(r.ok, true);
  const gainedCore = r.results.reduce((sum, x) => sum + (x.type === 'resource' ? (x.starCore || 0) : 0), 0);
  assert.equal(S.starchart.starCore, 100 - 90 + gainedCore, '扣十连成本，资源卡另返还星核');
  const ownedIds = Object.keys(S.starchart.threads);
  assert.ok(ownedIds.length <= 10, '十连新增线程 ≤10');
  assert.equal(Object.keys(S.starchart.gacha.owned).length, ownedIds.length);
  if (ownedIds.length) {
    const id = ownedIds[0];
    const before = S.starchart.threads[id].lv;
    const cpsBefore = S.starCps;
    S.starCps = 1e6;
    const up = upgradeStarThread(id);
    assert.equal(up.ok, true);
    assert.equal(S.starchart.threads[id].lv, before + 1);
    assert.ok(S.starCps < 1e6);
    assert.ok(cpsBefore >= 0);
  }
  const info = gachaPityInfo();
  assert.equal(info.total, 10);
});

test('D11 成长口径：等级 / 共鸣提高线程产出，耗速随等级提高', () => {
  const def = FIVE_STAR_THREADS[0];
  const lv1 = { lv: 1, dupe: 0, mood: '正常' };
  const lv10 = { lv: 10, dupe: 6, mood: '正常' };
  assert.ok(starThreadOutput(def, lv10) > starThreadOutput(def, lv1));
  assert.ok(starThreadDrain(def, lv10) > starThreadDrain(def, lv1));
  assert.ok(starThreadEffectiveOutput(def, lv1) > 0);
});

test('D11b 航线分配：默认空闲，分配后上阵，取消后回到空闲', () => {
  reset({
    chapter: '9', expeditionsDone: 20,
    starchart: {
      day: 0, starCore: 0, gacha: { pity5: 0, pity4: 0, total: 1, seed: 1, owned: {} },
      papers: {}, threads: { st_luke: { lv: 1, dupe: 0, mood: '正常', line: '', active: false } },
      lines: { explore: { lv: 5, points: 0 }, fleet: { lv: 0, points: 0 }, war: { lv: 0, points: 0 }, tech: { lv: 0, points: 0 } },
    },
  });
  const t = starState().threads.st_luke;
  assert.equal(starThreadLine(null, t), '', '抽到默认空闲');
  assert.equal(activeStarThreadsInLine('explore').length, 0);
  const r = assignStarThreadLine('st_luke', 'explore');
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(t.line, 'explore');
  assert.equal(t.active, true);
  assert.equal(activeStarThreadsInLine('explore').length, 1);
  assert.equal(assignStarThreadLine('st_luke', '').ok, true);
  assert.equal(t.line, '');
  assert.equal(t.active, false);
  assert.equal(activeStarThreadsInLine('explore').length, 0);
});

// ===== v5.0 征召图册：每类只保留最高级；虚空占位 =====
test('D12 图册纯函数：线程取最高星、资源取最高档、同级不覆盖、虚空取最高等级', () => {
  let a = emptyAlbum();
  a = recordAlbum(a, { type: 'thread', id: 'st_wedge', rarity: 4 });
  a = recordAlbum(a, { type: 'thread', id: 'st_luke', rarity: 5 });
  a = recordAlbum(a, { type: 'thread', id: 'st_leia', rarity: 5 });
  assert.equal(!!a.threads.st_wedge, true, '每只线程各自收录');
  assert.equal(!!a.threads.st_luke, true);
  assert.equal(!!a.threads.st_leia, true);
  a = recordAlbum(a, { type: 'resource', id: 'sr_core_s', tier: 1 });
  assert.equal(a.resources.core, 'sr_core_s');
  a = recordAlbum(a, { type: 'resource', id: 'sr_core_m', tier: 2 });
  assert.equal(a.resources.core, 'sr_core_m', '同物品取最高档');
  a = recordAlbum(a, { type: 'resource', id: 'sr_cps_s', tier: 1 });
  assert.equal(a.resources.cps, 'sr_cps_s', '不同物品分别收录');
  assert.equal(a.resources.core, 'sr_core_m', '低级不覆盖同物品');
  a = recordAlbum(a, { type: 'void', tier: 2 });
  a = recordAlbum(a, { type: 'void', tier: 1 });
  assert.equal(a.void, 2, '虚空取最高等级');
  const legacy = normalizeAlbum({ resource: 'sr_core_m', thread: 'st_luke', void: 2 });
  assert.equal(legacy.resources.core, 'sr_core_m', '旧档单条资源迁移到物品表');
  assert.equal(!!legacy.threads.st_luke, true, '旧档单条线程迁移到线程表');
  assert.deepEqual(normalizeAlbum(null), emptyAlbum());
});

test('D12b 保底：十连至少一个线程，90 抽内必出最高级线程', () => {
  for (let seed = 1; seed <= 10; seed++) {
    const g = defaultGachaState(seed);
    const r = drawGacha(g, 10, seed);
    assert.ok(r.some(x => x.type === 'thread'), `seed ${seed} 十连应至少 1 个线程`);
  }
  const g = defaultGachaState(99);
  g.pity5 = 89;
  const r = drawGacha(g, 1, 7);
  assert.equal(r[0].rarity, 5, '90 抽内必出最高级线程');
});

test('D13 抽卡写入图册：结果中最高星线程 / 最高档资源入册，虚空无来源保持 0', () => {
  reset({ expeditionsDone: 3, starCps: 1e6 });
  S.starchart = { day: 0, starCore: 1000, gacha: { pity5: 0, pity4: 0, total: 0, seed: 12345, owned: {}, album: emptyAlbum() }, papers: {}, threads: {}, lines: { explore: { lv: 1, points: 0 }, fleet: { lv: 0, points: 0 }, war: { lv: 0, points: 0 }, tech: { lv: 0, points: 0 } } };
  const r = pullStarGacha(10);
  assert.equal(r.ok, true);
  const album = normalizeAlbum(S.starchart.gacha.album);
  assert.equal(album.void, 0, '当前没有虚空来源');
  const threads = r.results.filter(x => x.type === 'thread');
  assert.ok(threads.length >= 1, '十连至少 1 个线程');
  for (const t of threads) assert.equal(!!album.threads[t.id], true, `线程图册应收录 ${t.id}`);
  const res = r.results.filter(x => x.type === 'resource');
  const bestByItem = {};
  for (const c of res) {
    const item = STAR_RESOURCE_CARD_BY_ID[c.id].item;
    if (!bestByItem[item] || (c.tier || 0) > (STAR_RESOURCE_CARD_BY_ID[bestByItem[item]].tier || 0)) bestByItem[item] = c.id;
  }
  for (const [item, id] of Object.entries(bestByItem)) {
    assert.equal(album.resources[item], id, `资源物品 ${item} 应记录最高档`);
  }
});

test('D14 图册持久化：旧档缺 album 自动补默认，线程可从 owned 回填最高星', () => {
  reset();
  S.starchart = { gacha: { total: 3, owned: { st_wedge: 1, st_luke: 2 } } };
  const a = starState().gacha.album;
  assert.equal(!!a.threads.st_luke, true, '线程图册从 owned 逐只回填');
  assert.equal(!!a.threads.st_wedge, true);
  assert.deepEqual(a.resources, {});
  assert.equal(a.void, 0);
});

test('D15 征召 UI：结果走弹窗、图册替换内联结果、含三类与虚空占位', () => {
  const exp = src('src/modules/expedition.js');
  const html = src('index.html');
  assert.ok(/id="gacha-modal"/.test(html), 'index.html 应有征召结果弹窗');
  assert.ok(/showGachaResults\(r\.results\)/.test(exp), '抽卡成功后应弹出结果');
  assert.ok(/gacha-album-group/.test(exp), '图册按物品分组渲染');
  assert.ok(/gacha-album-grid/.test(exp), '图册应渲染物品网格');
  assert.ok(/album\.threads\[/.test(exp) && /album\.resources\[/.test(exp), '图册按线程/物品取最高级');
  assert.ok(!/📜 征召结果/.test(exp), '旧内联结果区应移除');
  assert.ok(!/每个物品收录最高级/.test(exp), '图册标题不再写收录口径长句');
});
