// v5.2.20（用户 12-15 第 4 轮反馈，v5.2.21 升级为「自动参赛也是升级项」）：
//   ① 自动参赛 / 自动维护同构：都是 P房升级项（#dm-shop 的 race_auto / race_auto_maint），
//      买下后赛车面板顶栏出现无文字滑块，开启后对应动作图标隐藏；参赛 / 维护只保留图标。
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
    tech: { ai_core: true }, // v5.3.3：自动参赛需先解锁 AI 助手
    upgrades: { scooter: 1, pit_garage: 1, infinite_delve: 1 },
    resDiscovered: { dm: true }, gameMs: 1 + MS_PER_DAY,
  }, extra);
  R.ensureRacing(S);
  return S;
}

test('v5220-1 自动参赛 = P房升级项 + 全局滑块：解锁默认关，开启后自动上场，关掉回手动', () => {
  const st = base();
  R.buyRaceCar('f4', st);
  assert.equal(R.autoRaceUnlocked(st), false);
  assert.equal(R.autoRaceOn(st), false, '未解锁时滑块不可用/不生效');
  assert.equal(R.setAutoRaceOn(true, st), false, '未解锁不能开滑块');
  // 解锁（P房升级项）：解锁 ≠ 自动执行（与自动维护同构）
  assert.equal(R.unlockAutoRace(st).ok, true);
  assert.equal(st.upgrades.race_auto, 1, '解锁写入 P房升级项 race_auto');
  assert.equal(R.autoRaceUnlocked(st), true);
  assert.equal(R.autoRaceOn(st), false, '买下只是解锁，滑块默认关');
  R.stepRacing(0, st);
  assert.equal(R.raceCounts('f4', st).idle, 1, '滑块未开 → 空闲车不自动上场');
  // 开启滑块 → 自动上场
  assert.equal(R.setAutoRaceOn(true, st), true);
  assert.equal(R.autoRaceOn(st), true);
  R.stepRacing(0, st);
  assert.equal(R.raceCounts('f4', st).racing, 1, '滑块开启 → 空闲车自动上场');
  // 关滑块：手动模式，空闲车不再自动起赛，手动仍可点
  const st2 = base();
  R.buyRaceCar('f4', st2);
  R.unlockAutoRace(st2);
  R.setAutoRaceOn(true, st2);
  R.setAutoRaceOn(false, st2);
  R.stepRacing(0, st2);
  assert.equal(R.raceCounts('f4', st2).idle, 1, '滑块关闭 → 不自动上场，留给手动「参赛」');
  assert.equal(R.startRace('f4', st2).ok, true, '关闭滑块后仍可手动参赛');
  // 旧档迁移：只有按档 r.auto（旧语义）无全局开关 → 补升级项 + 开启态
  const st3 = base();
  st3.racing.auto = { f4: true, f3: false };
  delete st3.racing.autoOn;
  const r3 = R.ensureRacing(st3);
  assert.equal(st3.upgrades.race_auto, 1, '旧档按档自动迁到 P房升级项');
  assert.equal(r3.autoOn, true, '旧档已解锁自动的保持开启');
});

test('v5220-2 比赛面板：动作图标在右上角，自动参赛/维护都在顶栏（无文字滑块），P房不再卖按档解锁', () => {
  const src = stripJs(read('src/modules/racingPanel.js'));
  const card = src.slice(src.indexOf('function cardHtml'), src.indexOf('function visibleTiers'));
  const build = src.slice(src.indexOf('function buildHtml'), src.indexOf('function pitShopHtml'));
  const pit = src.slice(src.indexOf('function pitShopHtml'), src.indexOf('function pitSig'));
  // 参赛 / 维护：只有图标按钮（aria-label + data-tip），无可见文字，且放进卡片头 .race-head
  assert.match(card, /aria-label="参赛"[^>]*><span class="race-ico-ico">🏁<\/span><\/button>/, '参赛只保留 🏁 图标');
  assert.match(card, /aria-label="维护"[^>]*><span class="race-ico-ico">🔧<\/span><\/button>/, '维护只保留 🔧 图标');
  assert.ok(!/>参赛</.test(card) && !/>维护</.test(card), '动作按钮不带文字');
  assert.match(card, /<div class="race-head"><b>\$\{t\.name\}<\/b>\$\{acts\}<\/div>/, '动作图标放卡片右上角（档位名同一行）');
  // 自动参赛 / 自动维护：都在顶栏，无文字标签，开启后对应动作图标不渲染
  assert.match(card, /const arOn = autoRaceOn\(st\)/, '卡片读取全局自动参赛滑块');
  assert.match(card, /const amOn = autoMaintOn\(st\)/, '卡片读取全局自动维护滑块');
  assert.match(card, /const startBtn = !arOn/, '自动参赛开启后「参赛」隐藏');
  assert.match(card, /const maintBtn = !amOn/, '自动维护开启后「维护」隐藏');
  assert.match(build, /const arU = autoRaceUnlocked\(st\)/, '自动参赛滑块随 P房升级解锁才出现');
  assert.match(build, /data-race-auto-toggle="1"', aria: '自动参赛开关'/, '顶栏自动参赛滑块无文字标签');
  assert.match(build, /data-race-automaint-toggle="1"', aria: '自动维护开关'/, '顶栏自动维护滑块无文字标签');
  assert.ok(!/label:/.test(build), '顶栏两个滑块都不带文字标签');
  assert.ok(!/data-race-auto="/.test(pit), 'P房购车列表不再放按档自动参赛解锁按钮');
  // 签名 / 绑定 / 步进
  assert.match(src, /autoRaceOn\(st\) \? 1 : 0/, '结构签名包含自动参赛滑块开合');
  assert.match(src, /d\.raceAutoToggle\) res = \{ ok: setAutoRaceOn\(!autoRaceOn\(S\), S\)/, '滑块点击走 setAutoRaceOn');
  const racing = stripJs(read('src/modules/racing.js'));
  assert.match(racing, /if \(canRace && autoRaceOn\(st\)\) \{/, '自动上场按全局滑块开合判定');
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
