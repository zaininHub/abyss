// v5.4.0（用户 12-16 第 9 轮反馈）：
//   ① 探采平台按设施定价（不再沿用四档载具价格）；② 任务板缩小，日志与故事线对调；
//   ③ AI 助手恢复两列且加号不溢出；④ 内存上限升级项；⑤ 永恒矩阵卡参考科技树。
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

const { S, defaultState } = await import('../src/state.js');
const { BALANCE } = await import('../src/data/balance.js');
const { UPGRADES } = await import('../src/data/upgrades.js');
const { probePlatformCost } = await import('../src/modules/economy.js');
const R = await import('../src/modules/racing.js');
const { RACE } = await import('../src/data/racing.js');

function reset(extra = {}) {
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, defaultState(), extra);
  return S;
}

test('P1 探采平台：对外售价走设施曲线，旧四档价格不参与平台卡', () => {
  assert.equal(BALANCE.vehicles.platformBase, 15000, '平台起步价对齐灵感工坊 15000');
  assert.equal(BALANCE.vehicles.platformGrowth, 2.2, '平台成长对齐灵感工坊 2.2');
  const up = Object.fromEntries(UPGRADES.map(u => [u.id, u]));
  assert.equal(up.scooter.base, 1500, '旧档起步价恢复 1500');
  for (const id of ['scooter', 'convoy', 'orbital', 'submersible']) {
    assert.equal(up[id].growth, 1.30, `${id} 旧档成长恢复 1.30`);
  }
  const st = reset({ upgrades: {} });
  assert.equal(probePlatformCost(st), 15000);
  st.upgrades.scooter = 1;
  st.upgrades.convoy = 2;
  assert.equal(probePlatformCost(st), Math.ceil(15000 * Math.pow(2.2, 3)), '累计等级走同一条设施曲线');
  assert.match(read('src/modules/shop.js'), /buyVehicle\(target, price\)/, '平台卡按平台价购买');
  assert.ok(!/probePlatformCost\(S\)/.test(read('src/modules/ai.js')), 'AI 自动采购已删除');
});

test('P2 任务板缩小，右栏任务版/日志/故事线三块齐全，晋升迁入档案，AI 助手恢复两列', () => {
  const html = read('index.html');
  const side = html.slice(html.indexOf('<div class="side-col">'));
  const ids = ['id="projects"', 'id="log-panel"', 'id="storyline-panel"'];
  const pos = ids.map(id => side.indexOf(id));
  assert.ok(pos.every(p => p >= 0), '右栏三块齐全');
  for (let i = 1; i < pos.length; i++) assert.ok(pos[i] > pos[i - 1], `${ids[i]} 应在 ${ids[i - 1]} 之后`);
  assert.ok(!side.includes('id="prestige-panel"'), '晋升面板已迁入档案');
  assert.match(read('src/modules/prestige.js'), /data-prg-pane="prestige"[\s\S]*?id="prestige-panel"/, '档案晋升子页含晋升面板');
  const css = read('src/style.css');
  assert.match(css, /#projects \{\s*height: 226px;\s*min-height: 226px;\s*overflow-y: auto;/, '任务板固定为 3 张任务卡高度并内部滚动');
  assert.match(css, /\.ai-action-grid \{[^}]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/, 'AI 操作卡两列');
  assert.match(css, /\.ai-action \{[^}]*min-width: 0;[^}]*overflow: hidden;/, '动作卡可收缩并裁切溢出');
});

test('P3 内存上限：扩容升级 +10/级，购买被上限钳制，AI 不再超买', () => {
  reset({ upgrades: { pit_garage: 1 }, dm: 1e9 });
  R.ensureRacing(S);
  assert.equal(R.raceMemCap(S), 10, '初始内存上限 10');
  const first = R.buyRaceMem(20, S);
  assert.equal(first.ok, true);
  assert.equal(first.added, 10, '超过上限的请求只买到上限');
  assert.equal(S.racing.mem, 10);
  const full = R.buyRaceMem(1, S);
  assert.equal(full.ok, false);
  assert.equal(full.reason, '内存已达上限');
  S.upgrades.race_mem_cap = 2;
  assert.equal(R.raceMemCap(S), 10 + 2 * RACE.memCapStep);
  assert.equal(R.buyRaceMem(5, S).ok, true);
  assert.equal(S.racing.mem, 15, '扩容后可继续购买');
  const shop = read('src/modules/shop.js');
  assert.match(shop, /u\.id === 'race_mem_cap'\) return pitUnlocked\(\) && raceCarTotal\(\) > 0;/, '内存扩展开放给拥有赛车的玩家');
  assert.match(read('src/modules/ai.js'), /raceMemCap\(S\) - \(Number\(r\.mem\) \|\| 0\)/, 'AI 自动买内存按上限余量采购');
});

test('P4 永恒矩阵卡：改用科技树 .name/.desc/.cost 结构', () => {
  const prestige = read('src/modules/prestige.js');
  const tech = read('src/modules/tech.js');
  assert.match(prestige, /id="prg-meta-eternal" class="tech-grid"/, '永恒矩阵容器接入科技树网格');
  const item = tech.slice(tech.indexOf('function makeEternalItem'), tech.indexOf('function updateEternalItem'));
  assert.match(item, /<div class="name"><span>\$\{e\.name\}<\/span>/, '名称行与科技树一致');
  assert.match(item, /<div class="desc">\$\{e\.desc\}<\/div>/, '描述行与科技树一致');
  assert.match(item, /<div class="cost"[^>]*>/, '价格行与科技树一致');
  assert.ok(!/<div class="[ndc]"/.test(item), '不再输出旧短类名 n/d/c');
});
