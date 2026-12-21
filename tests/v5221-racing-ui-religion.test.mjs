// v5.2.21（用户 12-15 第 5 轮反馈）：
//   ① 赛车图标放大、悬浮文案精简、可点/不可点区分、图标移到卡片右上角；
//      自动参赛与自动维护同构（P房升级项 race_auto / race_auto_maint + 顶栏无文字滑块）；
//      参赛进度条文字完整显示（compact 条加高）。
//   ② 路线祝祷效果写清：哪条路线、作用于哪些通用建筑、加成的当前值是多少。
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

const { S, defaultState } = await import('../src/state.js');
const { MS_PER_DAY } = await import('../src/core/time.js');
const DATA = await import('../src/data/racing.js');
const UP = await import('../src/data/upgrades.js');
const FB = await import('../src/data/faithBuildings.js');
const R = await import('../src/modules/racing.js');

function base(extra = {}) {
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, defaultState());
  Object.assign(S, {
    chapter: '12', ep: 1e9, dm: 1e6, riftEmber: 0,
    tech: { ai_core: true }, // v5.3.3：自动参赛/自动维护需先解锁 AI 助手
    upgrades: { scooter: 1, pit_garage: 1, infinite_delve: 1 },
    resDiscovered: { dm: true }, gameMs: 1 + MS_PER_DAY,
  }, extra);
  R.ensureRacing(S);
  return S;
}

test('v5221-1 自动参赛升级项 race_auto：数据真源、P房揭示、解锁与全局滑块同构', () => {
  const u = UP.UPGRADES.find(x => x.id === 'race_auto');
  assert.ok(u, 'UPGRADES 应有 race_auto');
  assert.equal(u.name, '自动参赛');
  assert.equal(u.cat, 'dm');
  assert.equal(u.hidden, true, 'P房开张后才揭示');
  assert.equal(u.dmCost, DATA.RACE.autoRaceDmCost, '价格来自 RACE.autoRaceDmCost 单一真源');
  assert.ok(DATA.RACE.autoRaceDmCost > 0);
  const shop = stripJs(read('src/modules/shop.js'));
  assert.match(shop, /if \(u\.id === 'race_auto_maint' \|\| u\.id === 'race_auto'\) return pitUnlocked\(\) && aiUnlocked\(\);/, 'P房开张且 AI 解锁后揭示自动维护与自动参赛');
  assert.match(shop, /const DM_SKIP = \['pit_garage', 'infinite_delve', 'race_auto_maint', 'race_auto', 'race_mem_cap'\];/, 'P房项与无限下探不混进主商店仓储区');
  assert.match(stripJs(read('src/modules/ai.js')), /const DM_SKIP = \['race_auto_maint', 'race_auto'\];/);
  assert.match(read('src/data/mirror.js'), /\['race_auto_maint', 'race_auto'\]/, '苦行者契约同样盯自动参赛（P房付费升级）');
  const racing = stripJs(read('src/modules/racing.js'));
  assert.match(racing, /export function autoRaceUnlocked\(a = S, b = S\) \{[\s\S]*?upgrades\.race_auto/, '自动参赛解锁只看全局升级项（不按挡位）');
  assert.match(racing, /export function unlockAutoRace\(tierIdOrSt = S, stArg = S\) \{[\s\S]*?st\.upgrades\.race_auto = 1;/, '解锁写入升级项');
  // 运行时：解锁全局生效 + 滑块开关独立
  const st = base();
  R.buyRaceCar('f4', st);
  assert.equal(R.autoRaceUnlocked(st), false);
  const dmBefore = st.dm;
  assert.equal(R.unlockAutoRace(st).ok, true);
  assert.equal(st.dm, dmBefore - DATA.RACE.autoRaceDmCost, '扣一次升级价');
  assert.equal(R.unlockAutoRace(st).ok, false, '已解锁不可重复购买');
  assert.equal(R.autoRaceUnlocked(st), true);
  assert.equal(R.autoRaceOn(st), false, '解锁 ≠ 自动执行（与自动维护同构），滑块默认关');
  assert.equal(R.setAutoRaceOn(true, st), true);
  assert.equal(R.autoRaceOn(st), true);
  assert.equal(R.setAutoRaceOn(false, st), true);
  assert.equal(R.autoRaceOn(st), false);
});

test('v5221-2 手动动作可用性区分：参赛/维护各自判定，不可用给出原因', () => {
  const st = base({ dm: 1000 });
  const t = DATA.RACE_TIERS[0];
  R.buyRaceCar('f4', st);
  let act = R.raceActState('f4', st);
  assert.equal(act.canStart, true, '空闲车 + DM 足够 → 参赛可点');
  assert.equal(act.startReason, '');
  assert.equal(act.canMaint, false, '无待维护车 → 维护不可点');
  assert.equal(act.maintReason, '无待维护车');
  // DM 不足 → 参赛不可点并写明原因
  st.dm = 1;
  act = R.raceActState('f4', st);
  assert.equal(act.canStart, false);
  assert.equal(act.startReason, 'DM 不足');
  // 待维护车 + 内存不足 → 维护不可点；补内存后可点
  st.dm = 1000;
  const r = R.ensureRacing(st);
  r.cars.f4[0] = { s: 'maint', races: t.racesPerMaint, task: null };
  act = R.raceActState('f4', st);
  assert.equal(act.canStart, false, '没有空闲车 → 参赛不可点');
  assert.equal(act.startReason, '无空闲车');
  assert.equal(act.canMaint, false, '内存 0 → 维护不可点');
  assert.equal(act.maintReason, '内存不足');
  r.mem = t.memPerMaint;
  act = R.raceActState('f4', st);
  assert.equal(act.canMaint, true, '有内存 → 维护可点');
  // 已起维护工期的车不再重复起工
  r.cars.f4[0].task = { startMs: st.gameMs, durDays: t.maintDays };
  act = R.raceActState('f4', st);
  assert.equal(act.canMaint, false);
  assert.equal(act.maintReason, '无待维护车');
});

test('v5221-3 赛车 UI：图标放大在右上角、可点/不可点有区分、悬浮精简、进度条文字完整', () => {
  const src = stripJs(read('src/modules/racingPanel.js'));
  const card = src.slice(src.indexOf('function cardHtml'), src.indexOf('function visibleTiers'));
  assert.match(card, /<div class="race-head"><b>\$\{t\.name\}<\/b>\$\{acts\}<\/div>/, '动作图标移到卡片右上角');
  assert.match(card, /class="race-ico-btn\$\{act\.canStart \? '' : ' cant'\}"[\s\S]*?\$\{act\.canStart \? '' : ' disabled'\}><span class="race-ico-ico">🏁<\/span><\/button>/, '参赛图标按可用性加 cant + disabled（内层图标承载置灰）');
  assert.match(card, /class="race-ico-btn\$\{act\.canMaint \? '' : ' cant'\}"[\s\S]*?\$\{act\.canMaint \? '' : ' disabled'\}><span class="race-ico-ico">🔧<\/span><\/button>/, '维护图标按可用性加 cant + disabled（内层图标承载置灰）');
  const css = read('src/style.css');
  assert.match(css, /\.race-ico-btn \{[^}]*width: 28px; height: 28px;[^}]*font-size: 17px;/, '图标放大到 17px + 28px 点击区');
  assert.match(css, /\.race-ico-btn:disabled, \.race-ico-btn\.cant \{ cursor: not-allowed; \}/, '不可点禁用光标（按钮本体不透明，气泡不被遮挡）');
  assert.match(css, /\.race-ico-btn:disabled \.race-ico-ico, \.race-ico-btn\.cant \.race-ico-ico \{ opacity: \.28; filter: grayscale\(1\); \}/, '置灰/去色只作用于内层图标');
  assert.match(css, /\.race-ico-btn:hover:not\(:disabled\) \{ border-color: var\(--accent, #58a6ff\)/, '可点 hover 有高亮');
  assert.match(css, /\.gd-bar\.gd-bar-compact \{ height: 15px; margin: 4px 0 0; \}/, 'progress 条加高到 15px，文字不再被裁');
  assert.ok(!/\.gd-bar\.gd-bar-compact \{ height: 6px;/.test(css), '旧的 6px 高度必须移除');
  // 顶栏两个无文字滑块（自动参赛 / 自动维护）
  const build = src.slice(src.indexOf('function buildHtml'), src.indexOf('function pitShopHtml'));
  assert.match(build, /data-tip="自动参赛：空闲车自动上场"><span class="race-top-ico">🏁<\/span>\$\{switchHtml\(\{ on: autoRaceOn\(st\), attrs: 'data-race-auto-toggle="1"', aria: '自动参赛开关' \}\)\}/);
  assert.match(build, /data-tip="自动维护：满场自动维护"><span class="race-top-ico">🔧<\/span>\$\{switchHtml\(\{ on: autoMaintOn\(st\), attrs: 'data-race-automaint-toggle="1"', aria: '自动维护开关' \}\)\}/);
  assert.match(css, /\.race-top-ico \{ font-size: 16px; line-height: 1; \}/, '顶栏开关图标同样放大');
  // 悬浮文案精简（无长句）
  assert.ok(!/胜出得|游戏天后出结果|会自动开始维护并扣内存/.test(src), '悬浮文案已精简为短句');
  // 回归：动作区不再残留旧 .btn tiny 样式
  assert.ok(!/\.race-acts \.btn\.tiny/.test(css), '图标按钮不再走 .btn.tiny 小号样式');
});

test('v5221-4 路线祝祷效果写清：作用位、倍率与当前实际效果', () => {
  assert.equal(FB.traitBlessLabel('unity'), '团结祝祷：香火产出、宗室产出 +20%');
  assert.equal(FB.traitBlessLabel('siege'), '对抗祝祷：残页减免、宗室产出 +20%');
  assert.deepEqual(FB.traitBlessSlots('unity'), ['fp', 'loyal']);
  assert.deepEqual(FB.traitBlessSlots('siege'), ['relic', 'loyal']);
  const src = read('src/modules/religions.js');
  assert.ok(!/路线祝祷 \+\$\{Math\.round\(\(coreTraitMult/.test(src), '移除晦涩的「路线祝祷 +X%」孤标语');
  assert.match(src, /含\$\{traitName\}祝祷 ×\$\{mult\.toFixed\(1\)\}/, '建筑行写真名与倍率（如 含团结祝祷 ×1.2）');
  assert.match(src, /当前共 -\$\{Math\.round\(coreRelicDiscount\(b\.line, S\) \* 100\)\}%/, '残页行写当前实际减免');
  assert.match(src, /当前共 \+\$\{Math\.round\(coreLoyalBonus\(b\.line, S\) \* 100\)\}%/, '宗室行写当前实际忠诚加成');
  assert.match(src, /orgPicks\.map\(p => `\$\{p\.o\.name\}「\$\{p\.label\}」`\)/, '分宗说明列出两路线各自祝祷效果');
  assert.match(src, /<br>\$\{p\.label\}<\/span><\/button>/, '分宗选项按钮显示对应路线祝祷');
  assert.match(src, /本线已归 \$\{o\.name\}：\$\{splitDef \? traitBlessLabel\(splitDef\.trait\) : ''\}（已生效）/, '分宗后写明已生效的祝祷效果');
  assert.match(src, /const ask = `确认让「\$\{o\.name\}」成为本线正统？\\n\\n\$\{bd \? traitBlessLabel\(bd\.trait\) : ''\}\\n另一条路线将永久封存。`;/, '确认框写清路线祝祷内容');
});
