// v5.2.22（用户 12-15 第 6 轮反馈）：
//   ④ 旧档墙钟口径超长 buff 在载入时清洗（实报「产出-40%（196.18 游戏天）」）；
//   ⑥ 新增 AI 助手升级项「自动买内存」：RP 商店一次性激活 + 基础动作卡（占编后补待维护车内存，DM 消耗）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const store = {};
globalThis.localStorage = {
  getItem: k => store[k] ?? null,
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; },
  clear: () => { for (const k of Object.keys(store)) delete store[k]; },
};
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

const { S, defaultState, load, SAVE_KEY } = await import('../src/state.js');
const { MS_PER_DAY } = await import('../src/core/time.js');
const { BALANCE } = await import('../src/data/balance.js');
const { RACE, RACE_TIERS } = await import('../src/data/racing.js');
const REG = await import('../src/core/aiActionRegistry.js');
const AI = await import('../src/modules/ai.js');
const R = await import('../src/modules/racing.js');

test('v5222-4 旧档墙钟口径 buffUntil 在载入时清洗：196 游戏天残留清零，合法短期保留', () => {
  const GAME_MS = 1_000_000;
  // ① 墙钟口径残留：buffUntil 比游戏钟领先 196.18 游戏天 → 判定为旧口径脏值，清空
  store[SAVE_KEY] = JSON.stringify({
    _version: 6, gameMs: GAME_MS, buffMult: 0.6,
    buffUntil: GAME_MS + Math.round(196.18 * MS_PER_DAY),
  });
  const bad = load();
  assert.equal(bad.buffUntil, 0, '超长残留 buffUntil 清零');
  assert.equal(bad.buffMult, 1, '对应 debuff 倍率恢复');
  // ② 合法增益（5 游戏天，回归礼包上限）必须保留
  store[SAVE_KEY] = JSON.stringify({
    _version: 6, gameMs: GAME_MS, buffMult: 2,
    buffUntil: GAME_MS + 5 * MS_PER_DAY,
  });
  const good = load();
  assert.equal(good.buffUntil, GAME_MS + 5 * MS_PER_DAY, '合法时长不误清');
  assert.equal(good.buffMult, 2);
  // ③ 点击增益同理清洗
  store[SAVE_KEY] = JSON.stringify({
    _version: 6, gameMs: GAME_MS, clickBuffMult: 10,
    clickBuffUntil: GAME_MS + 100 * MS_PER_DAY,
  });
  const click = load();
  assert.equal(click.clickBuffUntil, 0);
  assert.equal(click.clickBuffMult, 1);
  delete store[SAVE_KEY];
});

function base(extra = {}) {
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, defaultState());
  Object.assign(S, {
    chapter: '12', ep: 1e9, rp: 1e8, dm: 1e5, tech: { ai_core: true },
    upgrades: { scooter: 1, pit_garage: 1, infinite_delve: 1 },
    resDiscovered: { dm: true }, gameMs: 1 + MS_PER_DAY,
  }, extra);
  S.ai = { ...S.ai, assistants: 2, crew: {}, actionCounts: {}, autoMem: false, autoMemUnlocked: false };
  R.ensureRacing(S);
  return S;
}

test('v5222-6 自动买内存：注册表 + 激活卡 + 执行器（缺内存才补、DM 不足停、不超买）', () => {
  assert.ok(REG.AI_ACTION_IDS.includes('mem'), '注册表新增 mem 动作');
  const a = REG.actionById('mem');
  assert.equal(a.switchKey, 'autoMem');
  assert.equal(a.group, 'basic');
  assert.equal(a.name, '自动买内存');
  assert.equal(REG.crewSizeOf('mem'), 1);
  assert.ok(REG.ALL_OFF_SWITCH_KEYS.includes('autoMem'));

  // 未解锁：不可激活、执行器前置不通过
  const st = base();
  assert.equal(AI.autoMemUnlocked(), false);
  assert.equal(AI.actionAvailable('mem'), false);
  S.rp = 10; // RP 不足
  assert.equal(AI.autoMemActivable(), false, 'RP 不足不可激活');
  S.rp = 1e8;
  assert.equal(AI.autoMemActivable(), true, 'AI 已解锁 + P房已开放 + RP 足够');
  const rp0 = S.rp;
  const act = AI.activateAutoMem();
  assert.equal(act.ok, true);
  assert.equal(S.ai.autoMemUnlocked, true);
  assert.equal(S.ai.autoMem, true);
  assert.equal(S.rp, rp0 - BALANCE.ai.aiAutoMem.activateCost, '扣除研究点');
  assert.equal(AI.activateAutoMem().ok, false, '不可重复激活');
  assert.equal(AI.actionAvailable('mem'), true);

  // 待维护车缺内存：按缺口买，DM 扣 RACE.memDmCost
  R.buyRaceCar('f4', S);
  const car = R.ensureRacing(S).cars.f4[0];
  const t4 = RACE_TIERS[0];
  car.s = 'maint'; car.races = t4.racesPerMaint; car.task = null;
  assert.equal(R.raceMemNeed(S), t4.memPerMaint);
  AI.setCrew('mem', 2);
  assert.equal(S.ai.crew.mem, 2);
  const dm0 = S.dm;
  assert.equal(AI.tickAI(150), true, '决策周期触发自动买内存');
  assert.equal(S.racing.mem, t4.memPerMaint, '按缺口补足 1 份');
  assert.equal(S.dm, dm0 - RACE.memDmCost, '消耗 1 份 DM');
  assert.equal(AI.actionCounts().mem, 1);

  // 已补足 → 不再购买
  const dm1 = S.dm;
  AI.tickAI(150);
  assert.equal(S.dm, dm1, '缺口为 0 不重复购买');
  assert.equal(AI.actionCounts().mem, 1);

  // 自动维护开启 → 补足的内存立即被消耗起工
  R.unlockAutoMaint(S);
  R.setAutoMaint(true, S);
  R.stepRacing(0, S);
  assert.ok(car.task, '自动维护立即起工');
  assert.equal(S.racing.mem, 0, '起工扣内存');

  // DM 不足 → 不买
  car.s = 'maint'; car.task = null;
  S.dm = 0;
  const c0 = AI.actionCounts().mem;
  AI.tickAI(150);
  assert.equal(AI.actionCounts().mem, c0, 'DM 不足不执行');
  assert.equal(S.racing.mem, 0);

  // 无 P房 → 未激活时也不能激活
  const st2 = base({ upgrades: {} });
  st2.rp = 1e8;
  assert.equal(AI.autoMemActivable(), false, 'P房未开放不可激活');
  assert.equal(AI.activateAutoMem().ok, false);

  // 源码接线：RP 商店激活卡 + 面板按激活态渲染动作卡
  const shop = stripJs(read('src/modules/shop.js'));
  assert.match(shop, /dataset\.autoMemActivate = '1'/, '商城研究点有激活卡');
  assert.match(shop, /data-auto-mem-activate/, '激活卡点击委托');
  assert.match(shop, /if \(g\.key === 'ai' && autoMemActivable\(\)\)/, '激活卡门控：条件不满足直接不渲染');
  const aiSrc = stripJs(read('src/modules/ai.js'));
  assert.match(aiSrc, /a\.id !== 'mem' \|\| autoMemUnlocked\(\)/, '面板按激活态渲染动作卡');
  assert.match(aiSrc, /mem: \(\) => !!\(S\.ai && S\.ai\.autoMemUnlocked && pitUnlocked\(S\)\)/, '执行前置');
});

test('v5222-6b 自动买内存受注册表统一占编/一键全关管理', () => {
  base();
  S.ai.assistants = 2;
  AI.autoMemActivable();
  S.rp = 1e8; S.ai.autoMemUnlocked = false;
  AI.activateAutoMem();
  AI.setAiSwitch('autoMem', true);
  assert.equal(AI.crewOf('mem'), 1, '默认占编 1 名');
  AI.allOffActions();
  assert.equal(S.ai.autoMem, false, '一键全关关闭 autoMem');
  assert.equal(AI.crewOf('mem'), 0, '占编释放');
});

test('v5222-3/2 赛车 UI：顶部四色状态灯 + 预计余烬，逐车图例行移除', () => {
  const src = stripJs(read('src/modules/racingPanel.js'));
  assert.ok(!/function legendHtml/.test(src), '图例行函数已删除');
  assert.ok(!/race-legend/.test(src), '面板不再渲染可见图例行');
  assert.match(src, /const RACE_STATE_LABEL = Object\.freeze\(\{ idle: '空闲', racing: '比赛中', rest: '休息', maint: '待维护' \}\)/, '状态说明覆盖四色灯');
  assert.match(src, /data-race-light-n="\$\{k\}"/, '顶部按颜色渲染四盏状态灯');
  assert.match(src, /data-race-car="\$\{t\.id\}:\$\{c\.idx\}"/, '逐车状态行带数据标记');
  assert.match(src, /race-car-eta/, '逐车状态显示剩余天数');
  assert.match(src, /data-race-expected/, '顶部展示当前预计余烬收入');
  assert.match(src, /<span class="race-ico-ico">🏁<\/span><\/button>/, '参赛图标包内层，置灰不影响气泡');
  assert.match(src, /<span class="race-ico-ico">🔧<\/span><\/button>/, '维护图标包内层');
  const b0 = src.indexOf('data-race-mem-buy');
  const buy = src.slice(b0, src.indexOf('</button>', b0));
  assert.ok(!/data-tip=/.test(buy), '内存购买按钮去除悬浮');
  assert.match(buy, /aria-label="购买 1 份内存/, '可读性保留在 aria-label');
  const css = read('src/style.css');
  assert.ok(!/#race-title/.test(css), '已移除赛车标题样式');
  assert.ok(!/\.race-legend/.test(css), '旧图例样式已清理');
});
