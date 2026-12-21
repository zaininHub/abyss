// v5.2.18（用户 12-15 第 2 轮反馈）：
//   ① 深渊页撤掉「探采」小分类并入总览；P房移入「赛车」子页；
//   ② 右列因晋升拆出「档案」变短 → 晋升面板吃满剩余高度、任务区内滚、操作贴底；
//   ③ 赛车：前一个档位解锁后才显示下一个，卡片不写解锁条件、不放购车按钮（购车放 P房）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, clear() {} };
globalThis.window = { addEventListener() {} };
globalThis.document = {
  getElementById: () => null,
  createElement: () => ({ style: {}, classList: { add() {}, remove() {}, toggle() {} }, addEventListener() {} }),
  body: { classList: { add() {}, remove() {} } },
  addEventListener() {},
};

const root = new URL('../', import.meta.url);
const read = p => readFileSync(new URL(p, root), 'utf8');
const stripJs = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const stripHtml = s => s.replace(/<!--[\s\S]*?-->/g, '');

const { S, defaultState } = await import('../src/state.js');
const { MS_PER_DAY } = await import('../src/core/time.js');
const R = await import('../src/modules/racing.js');

function base(extra = {}) {
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, defaultState());
  Object.assign(S, {
    chapter: '12', ep: 1e9, dm: 1e6, riftEmber: 0,
    upgrades: { scooter: 1, pit_garage: 1, infinite_delve: 1 },
    resDiscovered: { dm: true }, gameMs: 1 + MS_PER_DAY,
  }, extra);
  R.ensureRacing(S);
  return S;
}

test('v5218-1 深渊子页签：遗物并入总览，P房留在「赛车」子页', () => {
  const html = stripHtml(read('index.html'));
  const pane = html.slice(html.indexOf('id="tab-rift-tab"'), html.indexOf('id="tab-mirror"'));
  assert.ok(!pane.includes('data-abyss-subtab="probe"'), '「探采」子页签应撤掉');
  const seg = (a, b) => {
    const s = pane.indexOf(`data-abyss-subtab="${a}"`);
    const e = b ? pane.indexOf(`data-abyss-subtab="${b}"`) : pane.length;
    assert.ok(s >= 0 && e > s, `子页 ${a} 不存在或顺序异常`);
    return pane.slice(s, e);
  };
  const overview = seg('overview', 'race');
  for (const id of ['abyss-subres', 'probe-title', 'probe-switch-host', 'vehicle-title', 'relic-title', 'relics-panel']) {
    assert.ok(overview.includes(`id="${id}"`), `总览页应包含探采平台挂载点 #${id}`);
  }
  const race = seg('race', 'rift');
  for (const id of ['race-panel', 'dm-shop-title', 'race-car-shop', 'dm-shop']) {
    assert.ok(race.includes(`id="${id}"`), `赛车页应包含赛车与 P房挂载点 #${id}`);
  }
  assert.ok(!seg('rift', null).includes('dm-shop'), '裂隙页不应残留 P房');
  const rift = read('src/modules/rift.js');
  const tabs = rift.slice(rift.indexOf('const ABYSS_SUBTABS'), rift.indexOf('];', rift.indexOf('const ABYSS_SUBTABS')));
  assert.deepEqual([...tabs.matchAll(/id: '([a-z]+)'/g)].map(m => m[1]), ['overview', 'race', 'rift'],
    '子页签顺序应为 总览 / 赛车 / 裂隙');
});

test('v5218-2 右列铺满（v5.4.1 起晋升迁入档案）：任务版固定 3 卡高度内滚，故事线吃满剩余空间', () => {
  const css = read('src/style.css');
  assert.match(css, /\.side-col > \.projects-panel \{[^}]*max-height: none;/, '任务版不再被固定最大高度裁切');
  assert.match(css, /\.side-col > \.projects-panel > #projects \{[^}]*overflow-y: auto;/, '任务版固定高度内部滚动');
  assert.match(css, /\.side-col > #tab-storyline \{[^}]*flex: 1 1 auto;/, '故事线吃满右列剩余空间');
  assert.match(css, /#prestige-panel #prg-tasks \{[^}]*max-height:[^}]*overflow-y: auto;/, '档案内晋升任务列表限高内滚');
  assert.ok(!/\.side-col #tab-prestige\s*,\s*\.side-col #tab-storyline\s*\{\s*display:\s*block/.test(css),
    '旧的 #tab-prestige display:block 覆盖必须撤掉（否则压回非弹性列）');
});

test('v5218-3 赛车档位渐进显示：前一个解锁后才显示下一个', () => {
  const st = base();
  assert.equal(R.raceTierVisible('f4', st), true, 'F4 随 P房开放即可见');
  assert.equal(R.raceTierVisible('f3', st), false, 'F3 未解锁前不显示');
  assert.equal(R.raceTierVisible('f2', st), false, 'F2 要等 F3 解锁后才显示（前一个未解锁）');
  assert.equal(R.raceTierVisible('f1', st), false, 'F1 同理');
  R.ensureRacing(st).totalRaces = 8;
  assert.equal(R.raceTierVisible('f3', st), true, '累计 8 场后 F3 摆上货架');
  assert.equal(R.raceTierVisible('f2', st), true, 'F3 解锁后 F2 显示');
  assert.equal(R.raceTierVisible('f1', st), true, 'F2 显示后 F1 显示');
  assert.equal(R.raceTierVisible('nope', st), false, '未知档位不可见');
});

test('v5218-4 赛车卡片不写解锁条件/不放购车按钮；购车按钮放 P房', () => {
  const src = stripJs(read('src/modules/racingPanel.js'));
  const card = src.slice(src.indexOf('function cardHtml'), src.indexOf('function visibleTiers')).replace(/\/\/[^\n]*/g, '');
  assert.ok(!/解锁/.test(card), '赛车内不得写解锁条件文案');
  assert.ok(!/data-race-buy/.test(card), '赛车卡片内不得放购车按钮');
  assert.ok(!/data-race-lock|race-lock/.test(src), '旧锁定行与刷新逻辑应删除');
  const pit = src.slice(src.indexOf('function pitShopHtml'), src.indexOf('function pitSig'));
  assert.match(pit, /data-race-buy="\$\{t\.id\}"/, 'P房购车列表提供购车按钮');
  assert.match(pit, />购车<\/button>/, '按钮文案为「购车」');
  assert.match(src, /visibleTiers\(st\)\.map/, '卡片与购车列表均只渲染已显示档位');
  const main = stripJs(read('src/main.js'));
  assert.match(main, /renderRacingPanel\(document\.getElementById\('race-panel'\)\)/, '赛车面板随深渊页刷新');
  const shop = stripJs(read('src/modules/shop.js'));
  assert.match(shop, /renderRacingPanel\(document\.getElementById\('race-panel'\)\)/, '商店刷新链同步赛车与 P房购车');
});
