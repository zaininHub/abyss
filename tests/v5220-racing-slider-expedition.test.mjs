// v5.2.20（用户 12-15 第 4 轮反馈）：
//   ① 自动参赛：滑块无文字、P房升级后才出现，开启后「参赛」隐藏；自动维护：滑块无文字，开启后「维护」隐藏；
//      参赛 / 维护只保留图标，含义走悬浮提示（data-tip）。
//   ② 星际探索按钮不可点：可购态快刷只切 cant/cursor、从不回写 disabled 与文案 →
//      资源涨够后按钮仍 disabled；现渲染与快刷共用「原因」口径，写明队列已满 / EP 不足 / RP 不足 / 资源不足。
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

test('v5220-1 自动参赛拆成解锁 / 滑块：解锁默认开，关掉后不再自动上场', () => {
  const st = base();
  R.buyRaceCar('f4', st);
  assert.equal(R.autoRaceUnlocked('f4', st), false);
  assert.equal(R.autoRaceOn('f4', st), false, '未解锁时滑块不可用/不生效');
  assert.equal(R.setAutoRaceOn('f4', true, st), false, '未解锁不能开滑块');
  // 解锁（P房升级）：默认开启，等价旧档「解锁即自动」
  assert.equal(R.unlockAutoRace('f4', st).ok, true);
  assert.equal(R.autoRaceUnlocked('f4', st), true);
  assert.equal(R.autoRaceOn('f4', st), true, '买下默认开启滑块');
  assert.equal(R.ensureRacing(st).cars.f4[0].s, 'idle');
  R.stepRacing(0, st);
  assert.equal(R.raceCounts('f4', st).racing, 1, '滑块开启 → 空闲车自动上场');
  // 关滑块：手动模式，空闲车不再自动起赛
  const st2 = base();
  R.buyRaceCar('f4', st2);
  R.unlockAutoRace('f4', st2);
  assert.equal(R.setAutoRaceOn('f4', false, st2), true);
  assert.equal(R.autoRaceOn('f4', st2), false);
  R.stepRacing(0, st2);
  assert.equal(R.raceCounts('f4', st2).idle, 1, '滑块关闭 → 不自动上场，留给手动「参赛」');
  assert.equal(R.startRace('f4', st2).ok, true, '关闭滑块后仍可手动参赛');
  // 旧档迁移：只有 r.auto（旧语义）无 autoOn → 补成开启态
  const st3 = base();
  st3.racing.auto = { f4: true };
  delete st3.racing.autoOn;
  const r3 = R.ensureRacing(st3);
  assert.equal(r3.autoOn.f4, true, '旧档已解锁自动的档位保持自动开启');
  assert.equal(r3.autoOn.f3, false, '未解锁档位滑块为关');
});

test('v5220-2 比赛面板：动作只留图标 + 悬浮说明；两个自动都是无文字滑块，开启后对应按钮隐藏', () => {
  const src = stripJs(read('src/modules/racingPanel.js'));
  const card = src.slice(src.indexOf('function cardHtml'), src.indexOf('function visibleTiers'));
  const build = src.slice(src.indexOf('function buildHtml'), src.indexOf('function pitShopHtml'));
  // 参赛 / 维护：只有图标按钮（aria-label + data-tip），无可见文字
  assert.match(card, /aria-label="参赛">🏁<\/button>/, '参赛只保留 🏁 图标');
  assert.match(card, /aria-label="维护">🔧<\/button>/, '维护只保留 🔧 图标');
  assert.ok(!/>参赛</.test(card) && !/>维护</.test(card), '动作按钮不带文字');
  assert.match(card, /data-tip="参赛：/, '参赛悬浮说明保留');
  assert.match(card, /data-tip="维护：/, '维护悬浮说明保留');
  // 自动参赛滑块：仅解锁后出现；无 label；开启后参赛按钮不渲染
  assert.match(card, /const autoOpen = autoRaceUnlocked\(t\.id, st\)/, '滑块随 P房升级解锁才出现');
  assert.match(card, /const startBtn = canRace && !autoOn/, '滑块开启后「参赛」隐藏');
  assert.match(card, /const autoSwitch = autoOpen\s*\n?\s*\? switchHtml\(\{\s*\n?\s*on: autoOn,/, '自动参赛滑块只在解锁后渲染');
  assert.ok(!/label:/.test(card), '自动参赛滑块不带文字标签');
  assert.match(card, /data-race-auto-toggle="\$\{t\.id\}"/, '滑块带独立开关属性');
  // 自动维护：开启后「维护」隐藏；顶栏滑块无文字标签
  assert.match(card, /const maintBtn = !amOn/, '自动维护开启后「维护」隐藏');
  assert.ok(!/label:/.test(build), '自动维护滑块不带文字标签');
  assert.match(build, /class="race-top-switch" data-tip="自动维护开关/, '自动维护滑块有悬浮说明');
  // P房：自动参赛解锁按钮（升级项）与已解锁标记
  const pit = src.slice(src.indexOf('function pitShopHtml'), src.indexOf('function pitSig'));
  assert.match(pit, /data-race-auto="\$\{t\.id\}" data-race-cost="\$\{autoCost\}"/, 'P房提供自动参赛解锁按钮');
  assert.match(pit, />解锁自动参赛 \$\{fmt\(autoCost\)\} DM<\/button>/, '按钮写明解锁与价格');
  assert.match(pit, /class="race-pit-auto-done">自动参赛已解锁</, '解锁后 P房显示已解锁');
  // 签名 / 绑定 / 步进
  assert.match(src, /autoRaceOn\(t\.id, st\) \? 1 : 0/, '结构签名包含滑块开合（切换即重建）');
  assert.match(src, /d\.raceAutoToggle\) res = \{ ok: setAutoRaceOn\(d\.raceAutoToggle, !autoRaceOn\(d\.raceAutoToggle, S\)\) \}/,
    '滑块点击走 setAutoRaceOn');
  const racing = stripJs(read('src/modules/racing.js'));
  assert.match(racing, /if \(canRace && autoRaceOn\(t\.id, st\)\) \{/, '自动上场按滑块开合判定');
  const css = read('src/style.css');
  assert.match(css, /\.race-acts \.race-ico-btn \{[^}]*font-size: 13px;/, '图标按钮样式存在');
});

test('v5220-3 星际探索：不可派遣写明原因，且资源涨够后快刷恢复可点（回写 disabled）', () => {
  const src = stripJs(read('src/modules/expedition.js'));
  const refresh = src.slice(src.indexOf('export function refreshExpeditionAffordability'), src.indexOf('function renderColoniesHtml'));
  // 快刷必须回写 disabled / 文案 / 气泡（旧实现只切 cant 与 cursor）
  assert.match(refresh, /const reason = expeditionBtnReason\(g, c\);/, '快刷复用统一原因口径');
  assert.match(refresh, /el\.disabled = !ok;/, '快刷回写 disabled');
  assert.match(refresh, /el\.textContent = label;/, '快刷回写按钮文案');
  assert.match(refresh, /el\.removeAttribute\('data-tip'\)/, '恢复可派时清掉原因气泡');
  assert.match(refresh, /el\.setAttribute\('data-tip', tip\)/, '不可派时挂原因气泡');
  assert.match(refresh, /card\.classList\.toggle\('cant'/, '父卡片置灰同步随资源恢复');
  // 统一原因口径：队列满 / EP / RP / 资源不足
  const helper = src.slice(src.indexOf('function expeditionBtnReason'), src.indexOf('function renderExpeditionContent'));
  for (const s of ["return '队列已满'", "return '资源不足'", "return 'EP 不足'", "return 'RP 不足'"]) {
    assert.ok(helper.includes(s), `原因文案应包含 ${s}`);
  }
  assert.match(helper, /探索队列已满（进行中 \$\{S\.expeditions\.length\}\/\$\{maxExpeditions\(\)\}）/, '队列满气泡写明占位');
  // 渲染与快刷同口径：按钮文案写原因，探索中写明剩余天数
  const render = src.slice(src.indexOf('function renderExpeditionContent'), src.indexOf('export function tickExpeditions'));
  assert.match(render, /const reason = ex \? '' : expeditionBtnReason\(g, c\);/, '渲染与快刷共用原因口径');
  assert.match(render, /\$\{ex \? leftLabel\(left\) : \(reason \|\| '派遣'\)\}<\/button>/, '按钮写明原因，不再只剩灰色「派遣」');
  assert.match(render, /data-tip="探索中：到点自动返航，期间不能再次派遣该星球"/, '探索中写明朝向（非冷却）');
  // launchExpedition 仍独立校验，不能绕过 UI 直接派
  assert.match(src, /if \(S\.expeditions\.some\(ex => ex\.galaxyId === g\.id\)\) return \{ ok: false, reason: '该星球正在探索中' \};/);
});
