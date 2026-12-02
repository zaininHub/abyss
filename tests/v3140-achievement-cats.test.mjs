// v3.14.0 成就分类（面板筛选 chips）：纯 Node 单测
//
// 覆盖：分类表形态（13 类、key 唯一、冻结）、每条成就必须带合法 cat、每类非空且条数守恒、
//       registry 新纯函数（unlockedSorted 时间倒序 / achievementCatStats 分类统计）、
//       消费点静态断言（main.js chips + 委托 + 会话态、wiki 分类说明、index.html 静态计数、qaSurface 钩子）。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const read = p => readFileSync(join(SRC, p), 'utf8');

const data = await import('../src/data/achievements.js');
const reg = await import('../src/core/achievementRegistry.js');
const { ACHIEVEMENTS, ACH_CATS } = data;
const { ACH_CAT_KEYS, unlockedSorted, achievementCatStats } = reg;

console.log('[ach-cats] 分类表与数据层');

test('C1 分类表形态：13 类、key 稳定唯一、name/icon 非空、表冻结', () => {
  assert.equal(ACH_CATS.length, 13, 'v3.14.0 定稿 13 类；增删类需同步改本断言与面板口径');
  assert.deepEqual(ACH_CAT_KEYS, ACH_CATS.map(c => c.key), 'ACH_CAT_KEYS 与 ACH_CATS 同序对齐');
  const keys = new Set(ACH_CAT_KEYS);
  assert.equal(keys.size, 13, '分类 key 不得重复');
  for (const c of ACH_CATS) {
    assert.equal(typeof c.key, 'string', `分类 key 非空：${JSON.stringify(c)}`);
    assert.ok(c.name && c.name.length >= 2, `分类 ${c.key} 需有玩家可读 name`);
    assert.ok(c.icon, `分类 ${c.key} 需有 icon`);
  }
  assert.ok(Object.isFrozen(ACH_CATS), 'ACH_CATS 冻结，防运行时改表');
});

test('C2 每条成就必须带合法 cat（无缺、无未知），id 仍唯一', () => {
  const keys = new Set(ACH_CAT_KEYS);
  const ids = new Set();
  for (const a of ACHIEVEMENTS) {
    assert.ok(keys.has(a.cat), `成就 ${a.id} 的 cat「${a.cat}」不在 ACH_CATS——新增成就忘标分类`);
    assert.ok(!ids.has(a.id), `成就 id 重复：${a.id}`);
    ids.add(a.id);
  }
  assert.equal(ACHIEVEMENTS.length, 143, 'v3.14.0 定稿 139 条 + v3.15.0 编年史 4 条；扩充成就请同步更新本数与 v3100 计数');
});

test('C3 每类非空，各类条数守恒（求和 == 总数）', () => {
  const dist = {};
  for (const a of ACHIEVEMENTS) dist[a.cat] = (dist[a.cat] || 0) + 1;
  for (const c of ACH_CATS) {
    assert.ok((dist[c.key] || 0) >= 1, `分类 ${c.key} 为空——空类不该留在 chips 上`);
  }
  const sum = Object.values(dist).reduce((x, y) => x + y, 0);
  assert.equal(sum, ACHIEVEMENTS.length, '分类覆盖必须完整（每条恰属一类）');
});

console.log('[ach-cats] 注册表纯函数');

test('C4 unlockedSorted：时间倒序 + 旧档无时间戳回落注册表倒序 + 混合档有时间戳优先', () => {
  const [a0, a1, a2] = ACHIEVEMENTS; // 注册表前三位
  // 全部无时间戳：注册表倒序
  const s1 = unlockedSorted({ achievements: { [a0.id]: true, [a1.id]: true, [a2.id]: true }, achievementTimes: {} });
  assert.deepEqual(s1.map(d => d.id), [a2.id, a1.id, a0.id]);
  // 都有时间戳：新的在前
  const t = 1700000000000;
  const s2 = unlockedSorted({
    achievements: { [a0.id]: true, [a1.id]: true },
    achievementTimes: { [a0.id]: t, [a1.id]: t + 100 },
  });
  assert.deepEqual(s2.map(d => d.id), [a1.id, a0.id]);
  // 混合（旧档部分补时间戳）：有时间戳的优先于无时间戳的
  const s3 = unlockedSorted({
    achievements: { [a0.id]: true, [a1.id]: true, [a2.id]: true },
    achievementTimes: { [a2.id]: t },
  });
  assert.equal(s3[0].id, a2.id, '有时间戳的排最前');
  assert.deepEqual(s3.slice(1).map(d => d.id), [a1.id, a0.id], '无时间戳的回落注册表倒序');
  // 空 / 缺档安全
  assert.deepEqual(unlockedSorted(null), []);
  assert.deepEqual(unlockedSorted({}), []);
});

test('C5 achievementCatStats：13 类齐全、分类统计与手工口径一致、总数守恒', () => {
  const got = {};
  // 解锁每类第一条（按 ACHIEVEMENTS 顺序找到各类的第一个成就）
  const firstByCat = {};
  for (const a of ACHIEVEMENTS) if (!firstByCat[a.cat]) firstByCat[a.cat] = a.id;
  for (const id of Object.values(firstByCat)) got[id] = true;
  const S = { achievements: got, achievementTimes: {} };
  const stats = achievementCatStats(S);
  assert.equal(stats.length, 13);
  const totalSum = stats.reduce((x, c) => x + c.total, 0);
  assert.equal(totalSum, ACHIEVEMENTS.length, '各类 total 求和 == 成就总数');
  for (const c of stats) {
    assert.equal(c.unlocked, 1, `分类 ${c.key} 恰解锁其第一条（${firstByCat[c.key]}）`);
    assert.ok(c.unlocked <= c.total);
    assert.equal(c.total, ACHIEVEMENTS.filter(a => a.cat === c.key).length);
    assert.equal(c.name, ACH_CATS.find(x => x.key === c.key).name, 'name/icon 透传 ACH_CATS');
  }
  // 空档：全 0，total 仍守恒
  const zero = achievementCatStats({});
  assert.equal(zero.reduce((x, c) => x + c.unlocked, 0), 0);
  assert.equal(zero.reduce((x, c) => x + c.total, 0), ACHIEVEMENTS.length);
});

console.log('[ach-cats] 消费点静态断言');

test('C6 main.js 面板：chips 渲染 + 容器级委托 + 会话筛选态 + 全量计数口径', () => {
  const main = read('main.js');
  assert.ok(main.includes('data-ach-cat'), 'chips 与点击委托需挂 data-ach-cat');
  assert.ok(main.includes("let achCat = 'all'"), '筛选态 achCat 为会话级模块变量');
  assert.ok(main.includes('unlockedSorted(S)'), '排序口径下沉 registry，面板不得再手写时间倒序');
  assert.ok(main.includes('achievementCatStats(S)'), 'chips 进度走 achievementCatStats 同一口径');
  assert.ok(/achCat = key;[\s\S]{0,120}achPage = 1;/.test(main), '切类必须归 1 页（防旧 chunk 越界）');
  assert.ok(main.includes('ACH_CAT_KEYS.includes(key)'), '未知分类键需忽略（防脏 data 属性击穿重建）');
  assert.ok(main.includes('${nAll}/${defs.length}'), '「全部」chip 计数恒为全量口径 nAll，不受筛选影响（v3.14.3 h3 已去计数）');
  assert.ok(main.includes("if (key === achCat) return;"), '重复点击当前类不重建');
});

test('C7 wiki / 静态页 / qaSurface 同步', () => {
  const wiki = read('data/wiki.js');
  assert.ok(wiki.includes('13 个分类'), 'wiki 成就页需说明分类筛选');
  const html = readFileSync(join(SRC, '..', 'index.html'), 'utf8');
  assert.ok(html.includes('成就 <span class="sl-ind"'), 'index.html 静态 h3 为「成就 ▾」形态（v3.14.3 起不带计数，计数由 chips「全部 N/139」承担）');
  assert.ok(!html.includes('成就 <b'), '静态 h3 不得回填计数');
  const qa = read('core/qaSurface.js');
  assert.ok(qa.includes('achievementCatStats'), 'QA 面需暴露分类统计钩子');
});

test('C8 v3.14.1 chips 单行化：横滚不换行 + 渐隐按需 + 滚动位置语义', () => {
  const css = read('style.css');
  const m = css.match(/\.ach-cats\s*\{[^}]*\}/);
  assert.ok(m, 'style.css 需有 .ach-cats 规则（v3.14.1 样式自 main.js 内联收敛至此）');
  assert.match(m[0], /flex-wrap:\s*nowrap/, 'chips 恒单行不换行——压缩纵向空间的本体');
  assert.match(m[0], /overflow-x:\s*auto/, '溢出走横向滚动');
  assert.match(m[0], /scrollbar-width:\s*none/, '隐藏滚动条（Firefox）');
  assert.ok(css.includes('.ach-cats::-webkit-scrollbar'), '隐藏滚动条（webkit）');
  assert.ok(/\.ach-cats\.no-overflow\s*\{/.test(css), '不溢出时需关闭渐隐（首尾 chip 不蒙灰）');
  const main = read('main.js');
  assert.ok(main.includes('_achCatJump'), '切类需把选中 chip 滚入视野（innerHTML 重建会归零 scrollLeft）');
  assert.ok(main.includes('catsRow.scrollLeft = catScroll'), '周期重建需保持用户横向滚动位置');
});
