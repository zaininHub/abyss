// v5.3.3（用户 12-16 第 8 轮反馈）：
//   ① 右栏顺序 任务版 → 故事线 → 晋升 → 日志；② 探采载具涨价降频；
//   ③ AI 助手加号不溢出；④ 赞颂按钮可点击；⑤ 自动维护/参赛必须 AI 助手先解锁；
//   ⑥ 遗物并入总览（见 v511）；⑦ 排队赛车不算「比赛中」；
//   ⑧ 研究分组无可见项整体隐藏；⑨ 永恒矩阵迁入档案且只显示总价；
//   ⑩ 删除离线效率研究项。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, clear() {} };
globalThis.window = { addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }) };
globalThis.document = {
  getElementById: () => null,
  createElement: () => ({ style: {}, classList: { add() {}, remove() {}, toggle() {} }, addEventListener() {} }),
  body: { classList: { add() {}, remove() {} } },
  addEventListener() {},
  querySelectorAll: () => [],
};

const root = new URL('../', import.meta.url);
const read = p => readFileSync(new URL(p, root), 'utf8');
const stripHtml = s => s.replace(/<!--[\s\S]*?-->/g, '');

const { S, defaultState } = await import('../src/state.js');
const { MS_PER_DAY } = await import('../src/core/time.js');
const R = await import('../src/modules/racing.js');
const DATA = await import('../src/data/racing.js');
const { BALANCE } = await import('../src/data/balance.js');
const { UPGRADES } = await import('../src/data/upgrades.js');

function base(extra = {}) {
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, defaultState());
  Object.assign(S, {
    chapter: '12', ep: 1e9, dm: 1e6, riftEmber: 0,
    tech: {}, upgrades: { scooter: 1, pit_garage: 1, infinite_delve: 1 },
    resDiscovered: { dm: true }, gameMs: 1 + MS_PER_DAY,
  }, extra);
  R.ensureRacing(S);
  return S;
}

test('F1 右栏顺序：任务版 → 日志 → 故事线；晋升面板在档案内', () => {
  const html = stripHtml(read('index.html'));
  const side = html.slice(html.indexOf('<div class="side-col">'), html.indexOf('id="pet-float"'));
  const ids = ['id="projects"', 'id="log-panel"', 'id="storyline-panel"'];
  const pos = ids.map(id => side.indexOf(id));
  assert.ok(pos.every(p => p >= 0), `右栏缺少 ${ids.filter((_, i) => pos[i] < 0)}`);
  for (let i = 1; i < pos.length; i++) assert.ok(pos[i] > pos[i - 1], `${ids[i]} 应在 ${ids[i - 1]} 之后`);
  assert.ok(!side.includes('id="prestige-panel"'), '晋升面板已迁出右栏');
  const arc = read('src/modules/prestige.js');
  assert.match(arc, /data-prg-pane="prestige"[\s\S]*?id="prestige-panel"/, '晋升面板挂在档案晋升子页');
});

test('F2 探采平台：统一按设施定价，成长 2.20 减少购买次数', () => {
  const up = Object.fromEntries(UPGRADES.map(u => [u.id, u]));
  assert.match(read('src/data/balance.js'), /platformBase:\s*15000/);
  assert.match(read('src/data/balance.js'), /platformGrowth:\s*2\.2/);
  assert.equal(BALANCE.vehicles.platformBase, 15000);
  assert.equal(BALANCE.vehicles.platformGrowth, 2.2);
  assert.equal(up.scooter.base, 1500);
  for (const id of ['scooter', 'convoy', 'orbital', 'submersible']) assert.equal(up[id].growth, 1.30, `${id} 旧档成长回落到 1.30`);
});

test('F3 AI 助手操作行两列排列，加号不溢出', () => {
  const css = read('src/style.css');
  assert.match(css, /\.ai-action-grid\s*\{\s*display:\s*grid;\s*grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\);/, 'AI 操作行应两列');
  assert.match(css, /\.ai-action \{[^}]*min-width:\s*0;[^}]*overflow:\s*hidden;/, '动作卡允许收缩并裁掉溢出');
  assert.match(css, /\.ai-action-row\s*\{[^}]*min-width:\s*0;/, '操作行允许收缩');
});

test('F4 赞颂按钮不因 FP 未满被禁用，点击统一走 praiseSun 校验', () => {
  const rel = read('src/modules/religions.js');
  assert.match(rel, /<button class="btn" data-religion-praise="1"/, '赞颂按钮不应带 disabled 类');
  assert.match(rel, /closest\('\[data-religion-praise\]'\)[\s\S]{0,120}praiseSun\(\)/, '点击应调用 praiseSun');
});

test('F5 自动维护/自动参赛以 AI 助手解锁为前提', () => {
  const st = base();
  R.buyRaceCar('f4', st);
  assert.equal(R.autoMaintUnlocked(st), false);
  assert.deepEqual(R.unlockAutoMaint(st), { ok: false, reason: '需先解锁 AI 助手' });
  assert.equal(R.unlockAutoRace('f4', st).ok, false, 'AI 未解锁不能买自动参赛');
  assert.deepEqual(R.unlockAutoRace('f4', st), { ok: false, reason: '需先解锁 AI 助手' });

  st.tech.ai_core = true;
  assert.equal(R.unlockAutoMaint(st).ok, true);
  assert.equal(R.autoMaintUnlocked(st), true);
  assert.equal(R.unlockAutoRace('f4', st).ok, true);

  const shop = read('src/modules/shop.js');
  assert.match(shop, /if \(u\.id === 'race_auto_maint' \|\| u\.id === 'race_auto'\) return pitUnlocked\(\) && aiUnlocked\(\);/, '未解锁 AI 时不显示自动项');
});

test('F6 排队车不计入「比赛中」，但计入卡片总进度', () => {
  const st = base({ dm: 1e8, tech: { ai_core: true } });
  R.buyRaceCar('f4', st);
  R.buyRaceCar('f4', st);
  assert.equal(R.startRace('f4', st).ok, true);
  assert.equal(R.startRace('f4', st).ok, true);
  const c = R.raceCounts('f4', st);
  assert.equal(c.racing, 1);
  assert.equal(c.queued, 1);
  assert.equal(c.total, 2);
  const ps = R.raceProgressSummary('f4', st);
  assert.equal(ps.cars, 2);
  assert.ok(ps.totalDays > DATA.RACE_TIERS[0].raceDays, '总进度条把排队车工期一起拉长');
});

test('F7 研究分组没有可见项时整组隐藏；离线效率研究项已删除', () => {
  const shop = read('src/modules/shop.js');
  assert.match(shop, /function rpGroupShown\(g\) \{[\s\S]*?g\.ids\.some\(id => \{[\s\S]*?researchResourceUnlocked\(u\)/, '空分组应隐藏');
  assert.ok(!BALANCE.researchUpgs.some(u => u.id === 'rp_offline'), '离线效率研究项应删除');
  assert.ok(BALANCE.researchUpgs.some(u => u.id === 'rp_delve'), '扩展坞应仍有深渊观测');
  assert.ok(!shop.includes("'rp_offline'"), '研究分组不应再引用 rp_offline');
});

test('F8 永恒矩阵只在档案显示：科技页移除，档案动态出现「永恒」页签，价格只写总价', () => {
  const html = stripHtml(read('index.html'));
  assert.ok(!html.includes('id="eternal-list"'), '科技页不再有永恒矩阵列表');
  assert.ok(!html.includes('id="tech-es"'), '科技页不再有 ES 标题');
  assert.ok(!html.includes('主打 AI 能力与前期丝滑'), '旧标题文案已删除');

  const prestige = read('src/modules/prestige.js');
  assert.match(prestige, /function eternalArchiveVisible/, '档案应能判断永恒矩阵是否可见');
  assert.match(prestige, /\{ id: 'eternal', name: '永恒' \}/, '档案应有永恒子页签');
  assert.match(prestige, /renderEternal\(eternalEl\)/, '档案应渲染永恒矩阵');

  const tech = read('src/modules/tech.js');
  assert.ok(!/还差\s*\$\{/.test(tech), '永恒卡片不再显示还差多少 ES');
  assert.match(tech, /\$\{fmt\(cost\)\} ES/, '永恒卡片显示总价');
});
