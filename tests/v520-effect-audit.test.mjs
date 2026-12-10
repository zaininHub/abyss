// v5.1.12：升级项效果审计——「描述声称的加成必须真有着落」，以及一次购买只结算一次。
//
// 背景（本轮全仓审计）：有 6 处「卡面写着加成、代码里没有消费点」或「重复购买白扣资源」：
//   ① dmfeed「事件奖励 +100%」——events.js 从未读取
//   ② 回响·异兽共鸣「宠物经验 +100%/级」——pets.js 从未读取
//   ③ 深渊遗存「虚空锚·裂隙余烬 +25%/座」——legacyRiftMult 定义了但零调用
//   ④ 永恒矩阵「永恒暴击·每级暴击率 +0.5%」——doClick 只吃建筑暴击
//   ⑤ 天赋「暴击强化·本局暴击 ×3」——无任何消费点
//   ⑥ buyDmUpgrade 没有已购守卫——重复调用会重复扣 DM 但 `= 1` 不叠加
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// state.js 在模块求值时就会 load() 一次——先给 localStorage 打桩再动态导入
globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
const { S, defaultState } = await import('../src/state.js');
const { applyEvent } = await import('../src/modules/events.js');
const { createShopPurchase } = await import('../src/modules/shopPurchase.js');

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8');

function resetState() {
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, defaultState());
  S.upgrades = {};
  S.tech = {};
  S.buildings = {};
  S.storyline = 'default';
  S.ep = 0;
  S.rp = 0;
  S.dm = 0;
}

test('① dmfeed「事件奖励 +100%」实装：同一事件带与不带差 2 倍', () => {
  resetState();
  S.upgrades = { scribble: 1 };
  applyEvent({ type: 'ep', amount: 2 });
  const base = S.ep;

  resetState();
  S.upgrades = { scribble: 1, dmfeed: 1 };
  applyEvent({ type: 'ep', amount: 2 });
  const boosted = S.ep;

  assert.ok(base > 0, `基线事件应到账 EP，实际 ${base}`);
  assert.ok(Math.abs(boosted - base * 2) < 1e-6, `深渊供能应翻倍：${base} → ${boosted}`);
});

test('① dmfeed 只放大资源奖励，不改 buff 时长', () => {
  const durOf = (upgrades) => {
    resetState();
    S.upgrades = upgrades;
    const t0 = Date.now();
    applyEvent({ type: 'buff', mult: 3, dur: 100 }, 1);
    return S.buffUntil - t0;
  };
  const withFeeding = durOf({ dmfeed: 1 });
  const without = durOf({});
  // buffUntil 用 Date.now() 落账，两次调用相隔几毫秒——按 100ms 容差比较即可
  assert.ok(Math.abs(withFeeding - without) < 100, `buff 时长不应受深渊供能影响：${without} vs ${withFeeding}`);
});

test('② 异兽共鸣：宠物经验乘区读 echo_pet（源码 + 消费点双向）', () => {
  const pets = read('../src/modules/pets.js');
  assert.match(pets, /echoLv\('echo_pet'\)/, 'pets.js 应消费 echoLv("echo_pet")');
  assert.match(pets, /mult \*= 1 \+ echoLv\('echo_pet'\)/, '按 +100%/级 换算：× (1 + 等级)');
  assert.match(read('../src/modules/economy.js'), /export function echoLv/, 'echoLv 仍由 economy 提供');
});

test('③ 虚空锚：裂隙余烬乘区接上 legacyRiftMult', () => {
  const rift = read('../src/modules/rift.js');
  assert.match(rift, /legacyRiftMult/, 'rift.js 应 import 并使用 legacyRiftMult');
  assert.match(rift, /function emberMul\(\)[\s\S]{0,320}legacyRiftMult\(\)/, 'emberMul 应把它乘进余烬产出');
});

test('④⑤ 暴击：永恒暴击加概率、天赋暴击强化加伤害', () => {
  const main = read('../src/main.js');
  assert.match(main, /elv\('crit'\) \* 0\.005/, '永恒暴击每级 +0.5% 概率');
  assert.match(main, /S\.runTalent === 'crit' \? 3 : 1/, '天赋暴击强化 ×3');
  assert.match(main, /critChance > 0 && Math\.random\(\) < critChance/, '无建筑时也能靠概率触发（否则加成永远无效）');
});

test('⑥ buyDmUpgrade：已购项拒绝再次购买，不重复扣 DM', () => {
  resetState();
  S.dm = 100;
  const p = createShopPurchase({
    S, save: () => {}, toast: () => {}, dirty: {}, accessCheck: () => ({ ok: true }),
    VEHICLE_IDS: ['scooter', 'convoy', 'orbital', 'submersible'],
    bulkCostCalc: () => 0, computeCps: () => 0, totalDrainPerSec: () => 0,
    spendRes: () => {}, buyRes: () => {},
  });
  const u = { id: 'dmfeed', dmCost: 20 };
  assert.equal(p.buyDmUpgrade(u), true, '首次购买成功');
  assert.equal(S.dm, 80, '扣 20 DM');
  assert.equal(p.buyDmUpgrade(u), false, '二次购买应被拒绝');
  assert.equal(S.dm, 80, '拒绝时不得再扣 DM');
  assert.equal(S.upgrades.dmfeed, 1, '等级不被重写');
});

test('⑦ 深渊商店一次性项的价格口径：买一次只记一次等级', () => {
  resetState();
  S.dm = 1000;
  const p = createShopPurchase({
    S, save: () => {}, toast: () => {}, dirty: {}, accessCheck: () => ({ ok: true }),
    VEHICLE_IDS: [], bulkCostCalc: () => 0, computeCps: () => 0, totalDrainPerSec: () => 0,
    spendRes: () => {}, buyRes: () => {},
  });
  for (const id of ['dmsight', 'dmfeed', 'dmprotocol']) p.buyDmUpgrade({ id, dmCost: 10 });
  assert.deepEqual(S.upgrades, { dmsight: 1, dmfeed: 1, dmprotocol: 1 }, '三项各记 1 级');
  assert.equal(S.dm, 970, '三项共扣 30 DM');
});

test('⑧ 文案守卫：机制解释不得回到界面（源码级反向断言）', () => {
  const strip = s => s
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n').map(l => l.replace(/\/\/.*$/, '')).join('\n');
  const files = [
    '../src/main.js', '../src/modules/shop.js', '../src/modules/pets.js',
    '../src/modules/tech.js', '../src/modules/delve.js', '../src/modules/events.js',
    '../src/data/balance.js', '../src/data/techs.js', '../src/modules/shapes.js',
  ];
  const banned = [
    ['按离线效率', '离线结算公式'],
    ['折扣只作用于科技树研究价', '科技树折扣范围'],
    ['超出上限的部分被丢弃', 'EP 溢出机制'],
    ['含等级/世代/里程碑乘区', '乘区术语'],
    ['族内封顶：建筑数量受控', '建筑数量限制说明'],
    ['已折算进建筑体系', '旧档迁移说明'],
    ['每决策周期自动买最便宜的已解锁科技', 'AI 决策算法'],
    ['不直接加 CPS', '建筑生效链路说明'],
    ['欠薪产出系数', '系数式写法（应说人话：欠薪时产出 X%）'],
    ['效果常驻生效', '冗余机制注脚'],
  ];
  for (const f of files) {
    const src = strip(read(f));
    for (const [needle, why] of banned) {
      assert.ok(!src.includes(needle), `${f} 不应再出现「${needle}」（${why}）`);
    }
  }
});

test('⑨ 文案守卫：深潜周期一律游戏天，不再出现「10 分钟」', () => {
  const delve = read('../src/modules/delve.js');
  assert.ok(!/\d+ 分钟/.test(delve), '深潜面板不得再出现「N 分钟」');
  assert.match(delve, /DELVE\.cycleSec \/ SEC_PER_DAY/, '周期文案应由 SEC_PER_DAY 换算');
});

test('⑩ 熵减协议描述与实现一致（矩阵腐化惩罚 -33%）', () => {
  const techs = read('../src/data/techs.js');
  assert.match(techs, /entropy_reduce[\s\S]{0,120}矩阵腐化惩罚 -33%/, '卡面按真实效果描述');
  assert.ok(!/解锁「净化节点」族/.test(techs), '旧「解锁净化节点族」描述与实现不符，应删除');
});

test('⑪ buyPet：在册异兽拒绝再次购买，不覆写已有记录', () => {
  const pets = read('../src/modules/pets.js');
  const guard = pets.indexOf('S.pets[petDef.id]) return false');
  const write = pets.indexOf('S.pets[petDef.id] = {');
  assert.ok(guard > 0, 'buyPet 应有已购守卫');
  assert.ok(write > guard, '守卫必须在整条记录覆写之前');
  // 渲染侧 buyable 仍应过滤在册异兽——两道防线都在
  assert.match(pets, /petTable\(\)\.filter\(p => !ownedIds\.includes\(p\.id\)/, '渲染侧仍不出售在册异兽');
});
