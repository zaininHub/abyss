// v4.6.29 乐园双轨零食 + 双仓库存：宠物维持吃粮食（v4.6.28），PT 只在玩家主动购买时离散扣减。
//   ① 通用零食便宜效果差：入零食仓，在异兽卡上点「投喂」消耗 1 份 → 该异兽 +60 经验（v4.6.38 改卡面投喂）；
//   ② 专用零食效果好且贵：按宠物类型买即投喂单只 +240 经验，价格 60×tier；
//   ③ 粮食/零食各有仓库（解锁 PT 同步送初始仓 200/20），PT 升级扩容 ×2/级。
import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.document = { getElementById: () => null, createElement: () => ({ style: {}, classList: { add() {}, remove() {} } }), body: { classList: { add() {}, remove() {} } }, addEventListener() {} };
globalThis.window = { addEventListener() {} };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.performance = { now: () => Date.now() };
globalThis.requestAnimationFrame = () => 0;

const { S, defaultState } = await import('../src/state.js');
const { PET_FOOD_PACK, PET_SNACK, PET_SNACK_SPECIAL_EXP, snackSpecialPrice, petSiloFoodCap, petSiloSnackCap, siloFoodCost, siloSnackCost, petsStarving, HUNGER_MAX, HUNGER_EAT_RATE, HUNGER_SLOW_BELOW, HUNGER_SLOW_MULT, STARVE_DEATH_SEC, hungerState } = await import('../src/data/pets.js');
const P = await import('../src/modules/pets.js');
const ai = await import('../src/modules/ai.js');
const { readFileSync } = await import('fs');

function base() {
  Object.assign(S, defaultState());
  S.pets = { hamster: { icon: '🐀', name: '庭鼠', level: 1, exp: 0, gen: 1, tier: 1 } };
  S.activePets = ['hamster'];
  S.pt = 100000;
  S.petFood = 0;
  S.petSnack = 0;
}

test('P1 维持吃粮食，不再直接扣 PT（pt:upkeep 流源码级）', async () => {
  const src = readFileSync(new URL('../src/systems/resourceFlows.js', import.meta.url), 'utf8');
  const start = src.indexOf("id: 'pt:upkeep'");
  const body = src.slice(start, src.indexOf('RESOURCE_FLOW_IDS', start));
  assert.ok(/S\.petFood/.test(body), 'pt:upkeep 应消耗 S.petFood');
  assert.ok(!/S\.pt = Math\.max\(0/.test(body), 'pt:upkeep 不再直接扣 PT');
  assert.ok(!/spendRes\('pt'/.test(body), '粮食消耗不再计入「消耗 PT」任务进度');
  const hstart = src.indexOf("id: 'pt:hatch'");
  const hatch = src.slice(hstart, src.indexOf("id: 'fuel:burn'", hstart));
  assert.ok(!/petUpkeepTotalPerSec|upkeepPaceEp/.test(hatch), '孵化流不再被维持牵动');
});

test('P2 粮仓：买粮入仓受容量限制，满仓买不进；买异兽附赠 100 口粮也受限', () => {
  base();
  assert.equal(petSiloFoodCap(0), 200, '初始粮仓 200');
  S.petFood = 190;
  const bought = P.buyFoodPack();
  assert.ok(bought && bought.ok, '买入成功（v4.6.31 返回 {ok,food,cap,price}）');
  assert.equal(bought.food, 200, '返回当前粮仓水位');
  assert.equal(S.petFood, 200, '超出部分被仓容截断');
  assert.equal(P.buyFoodPack(), false, '满仓买不进');
  S.pt = 10; const f0 = S.petFood;
  assert.equal(P.buyFoodPack(), false);
  assert.equal(S.petFood, f0);
  // 附赠口粮同样受仓容限制
  S.pt = 100; S.petFood = 150;
  assert.equal(P.buyPet({ id: 'cat', icon: '🐈', name: '影猫', price: 50, tier: 1 }), true);
  assert.equal(S.petFood, 200, '附赠 100 被截到仓容上限');
});

test('P3 通用零食：入零食仓；专用零食入仓专用货架；投喂只在异兽卡上进行（v4.6.38 m09922）', () => {
  base();
  assert.equal(petSiloSnackCap(0), 20, '初始零食仓 20');
  // 通用：买入仓（不需要出战）
  S.activePets = [];
  const pt0 = S.pt;
  assert.equal(P.buySnack(), true);
  assert.equal(S.petSnack, 1);
  assert.equal(S.pt, pt0 - PET_SNACK.price);
  S.petSnack = petSiloSnackCap(0);
  assert.equal(P.buySnack(), false, '零食仓满买不进');
  // 投喂：唯一入口是异兽卡上的「投喂」按钮（feedPet）——先吃专用，再吃通用
  S.petSnack = 2; S.activePets = ['hamster'];
  S.pets.hamster.exp = 0;
  assert.ok(P.feedPet('hamster'), '通用零食可投喂');
  assert.equal(S.petSnack, 1);
  assert.equal(S.pets.hamster.exp, PET_SNACK.exp);
  assert.ok(P.feedPet('hamster'));
  assert.equal(S.petSnack, 0);
  assert.equal(P.feedPet('hamster'), false, '零食仓（专用/通用）都没有存货不能投喂');
  // 专用：价格按档位、买入专用货架（不即时加经验、不占通用零食仓）
  // v4.8.10：PT 速率降到 0.10/s/级，零食/口粮价格同步 ×0.4
  assert.equal(PET_SNACK.price, 32, '通用零食 32 PT');
  assert.ok(PET_SNACK.price > PET_FOOD_PACK.price, '通用零食 32 贵于干粮袋 30');
  assert.equal(snackSpecialPrice(1), 60);
  assert.equal(snackSpecialPrice(4), 240);
  S.pets.hamster.exp = 0;
  S._petBuys = { snack: 30 }; // v4.8.10：先买够通用零食才解锁专用
  const pt1 = S.pt;
  assert.equal(P.buySnackSpecial('hamster'), true);
  assert.equal(S.pt, pt1 - 60);
  assert.equal(S.pets.hamster.exp, 0, '专用零食购买后入仓，不即时投喂');
  assert.equal(S.petSnack, 0, '专用零食不占通用零食仓');
  assert.equal(S.petSnackSpecial.hamster, 1, '入专用货架');
  // 投喂时优先吃专用（+240）
  const r = P.feedPet('hamster');
  assert.equal(r && r.kind, 'special', '先吃专用');
  assert.equal(S.pets.hamster.exp, PET_SNACK_SPECIAL_EXP);
  assert.equal(S.petSnackSpecial.hamster, 0);
  // 专用零食也不越经验上限
  S.petSnackSpecial.hamster = 1;
  S.pets.hamster.exp = P.petExpNeed(1) - 10;
  P.feedPet('hamster');
  assert.ok(S.pets.hamster.exp <= P.petExpNeed(1), '专用零食也不顶破升级线');
});

test('P4 仓库升级：PT 扩容 ×2/级，两仓独立', () => {
  base();
  const pt0 = S.pt;
  assert.equal(P.upgradeSilo('food'), true);
  assert.equal(petSiloFoodCap(1), 400);
  assert.equal(P.petFoodCap(), 400);
  assert.equal(P.upgradeSilo('snack'), true);
  assert.equal(petSiloSnackCap(1), 40);
  assert.equal(P.petSnackCap(), 40);
  const spent = siloFoodCost(0) + siloSnackCost(0);
  assert.equal(S.pt, pt0 - spent);
  // 钱不够升不了
  S.pt = 10;
  assert.equal(P.upgradeSilo('food'), false);
  assert.equal(P.petFoodCap(), 400);
});

test('P5 休战判定与面板文案（粮仓独立分区、零食双轨、仓库升级按钮齐全）', () => {
  base();
  assert.equal(petsStarving(0, 1), true);
  assert.equal(petsStarving(5, 1), false);
  S.petFood = 0;
  assert.equal(P.petStarving(), true);
  S.petFood = 20;
  assert.equal(P.petStarving(), false);
  const src = readFileSync(new URL('../src/modules/pets.js', import.meta.url), 'utf8');
  assert.ok(/>粮仓 · 口粮 \$\{food\}\/\$\{fCap\}<\//.test(src), 'v4.8.9 粮仓标题 =「粮仓 · 口粮 X/Y」（去括号）');
  assert.ok(/>乐园 · 零食 \$\{snackStock\}\/\$\{sCap\}<\//.test(src), 'v4.8.9 乐园标题 =「乐园 · 零食 X/Y」（去括号）');
  assert.ok(!/· 专用 \$\{/.test(src), '专用计数不再单独展示');
  assert.ok(/snackTotalStock\(\) >= petSnackCap\(\)/.test(src), '专用零食同样占零食仓合并容量');
  assert.ok(!/买了入仓/.test(src), 'v4.6.43：去掉「买了入仓…」提示语');
  assert.ok(/data-pets-food-head/.test(src) && /data-pets-snack-head/.test(src), '标题计数走 refreshPetGridLive 实时刷新');
  // v4.8.11：实时刷新必须与首渲同格式（点号），否则购买后标题会变回括号
  assert.ok(/foodHead\.textContent = `粮仓 · 口粮 \$\{foodNow\}\/\$\{foodCapNow\}`/.test(src), '粮仓实时刷新用「粮仓 · 口粮」');
  assert.ok(/snackHead\.textContent = `乐园 · 零食 \$\{snackNow \+ specTotalNow\}\/\$\{snackCapNow\}`/.test(src), '乐园实时刷新用「乐园 · 零食」');
  assert.ok(!/粮仓（口粮：/.test(src) && !/乐园（零食：/.test(src), '不再回写括号格式');
  // v4.6.32 反馈①：卡面粮食条改显示「果腹度」
  assert.ok(/果腹 \$\{hgPct\}%/.test(src) && !/粮食 \$\{foodPct\}%/.test(src), '卡面条显示果腹度而非粮仓水位');
  // v4.6.32 反馈②：三档口粮（干粮袋/鲜肉箱/秘酿桶）
  assert.ok(/PET_FOOD_GOODS\.find/.test(src) && /干粮袋|鲜肉箱|秘酿桶/.test(src), '三档口粮商品');
  assert.ok(/data-pet-feed/.test(src) && /pet-feed-btn/.test(src), '卡面「投喂」按钮（v4.6.38 零食消费唯一入口）');
  assert.ok(!/data-pet-snack-feed/.test(src) && !/feedSnacks/.test(src), '「投喂全体」已移除（m09922）');
  assert.ok(/data-pet-snack-special/.test(src), '专用零食卡');
  assert.ok(/\$\{p\.name\}粮<|PET_TREATS\[id\]/.test(src), '风味零食命名（芝士块/毛线球…，经 PET_TREATS）');
  // v4.6.32 反馈③：描述走拟人短句（不提是谁，但一看就知道是谁的心头好）
  assert.ok(/\$\{tr\.flavor\}/.test(src), '专用零食卡面走 flavor 短句');
  assert.ok(!/适合|庭鼠粮|影猫粮/.test(src.match(/pet-snack-special[\s\S]{0,400}/)?.[0] || ''), '专用零食卡不指名道姓');
  assert.ok(!/专用零食·/.test(src) && !/专用配方：只喂这一只/.test(src), '不再出现「专用零食·XX」直白卡面');
  assert.ok(/data-pet-silo-food/.test(src) && /data-pet-silo-snack/.test(src), '两座仓库升级按钮');
  assert.ok(/通用零食/.test(src), '通用零食保留');
  assert.ok(!/异兽商店（PT：/.test(src), '商店标题保持无括号');
  // v4.6.33 反馈②：仓满（会溢出）时商品卡灰显 + 灰显卡点击一律不生效
  assert.ok(/const afford = \(S\.pt \|\| 0\) >= g\.price && !foodFull;/.test(src), '口粮卡仓满灰显');
  assert.ok(/snackAfford = \(S\.pt \|\| 0\) >= PET_SNACK\.price && !snackFull/.test(src), '零食卡仓满灰显');
  assert.ok(/\.pet-card\.cant'\)\) return;/.test(src), '灰显卡点击一律拦截');
});

test('P9 自动买粮购买激活（与自动购建同款）', () => {
  base();
  // v4.6.34：激活后必须置 dirty.ai（AI 面板免刷新即时出现动作卡；同 tech.js auto_tech 先例）
  const shopSrc = readFileSync(new URL('../src/modules/shop.js', import.meta.url), 'utf8');
  for (const m of ['activateAutoBuild()', 'activateAutoFeed()']) {
    const at = shopSrc.indexOf(m);
    assert.ok(at > 0, `shop.js 调用 ${m}`);
    assert.ok(/dirty\.ai\s*=\s*true/.test(shopSrc.slice(at, at + 260)), `${m} 成功分支 260 字符内置 dirty.ai`);
  }
  S.rp = 10000;
  S.ai = { ...S.ai, autoFeedUnlocked: false, autoFeed: false };
  // 未激活：动作前置为假（feed 不进 AI 池）
  assert.equal(ai.actionAvailable('feed'), false, '未激活时 feed 前置不通过');
  // 无异兽不可激活
  S.pets = {};
  const r0 = ai.activateAutoFeed();
  assert.equal(r0.ok, false, '无异兽拒绝激活');
  S.pets = { hamster: { icon: '🐀', name: '庭鼠', level: 1, exp: 0, gen: 1, tier: 1 } };
  // 研究点不足不可激活
  S.rp = 10;
  assert.equal(ai.autoFeedActivable(), false, 'RP 不足不可激活');
  S.rp = 10000;
  // 激活：扣 6000 RP（v4.8.9 与自动购建同档再提价）、解锁并默认开启
  const r = ai.activateAutoFeed();
  assert.equal(r.ok, true, '激活成功');
  assert.equal(r.cost, 6000, '激活价 6000 RP（v4.8.9 中期 RP 需求上调）');
  assert.equal(S.ai.autoFeedUnlocked, true);
  assert.equal(S.ai.autoFeed, true, '激活即默认开启');
  assert.equal(S.rp, 10000 - 6000);
  assert.equal(ai.actionAvailable('feed'), true, '激活后 feed 前置通过');
  // 重复激活拒绝
  assert.equal(ai.activateAutoFeed().ok, false);
});

test('P6 饥饿度（v4.6.42「饿了才吃」）：果腹线上不进食不耗粮、跌破果腹线才进食、断粮下降/濒死饿死（须重新购买）', async () => {
  base();
  // 果腹线以上（hunger 70 ≥ 60）+ 有粮：不进食，果腹度缓慢回落（-0.4/s）
  S.petFood = 500;
  S.pets.hamster.hunger = 70; S.pets.hamster.exp = 0;
  P.gainPetExp(5);
  assert.equal(S.pets.hamster.hunger, 68, '果腹线上不进食：70 − 5s×0.4 = 68');
  assert.ok(Math.abs(S.pets.hamster.exp - P.petXpPerSec(1) * 5) < 1e-9, '果腹以上正常经验 ×1');
  // v4.6.45「一口吃饱」：跌破果腹线（<60）→ 单帧吃满到 100，粮食一次扣清（(100−50)/4 = 12.5，v3.12.16 提耗：速率 5→4）
  S.pets.hamster.hunger = 50; // 已在果腹线下
  const foodBefore = S.petFood;
  P.gainPetExp(1);
  assert.equal(S.pets.hamster.hunger, HUNGER_MAX, '饿了 → 一口吃饱到 100');
  assert.ok(Math.abs((foodBefore - S.petFood) - (HUNGER_MAX - 50) / HUNGER_EAT_RATE) < 1e-9, `粮食一次扣清 ${(HUNGER_MAX - 50) / HUNGER_EAT_RATE}（实际 ${foodBefore - S.petFood}）`);
  // 吃饱后待食缓降，不会再连续扣粮
  const after = S.petFood;
  P.gainPetExp(5);
  assert.equal(S.petFood, after, '果腹线上不进食不耗粮');
  assert.ok(S.pets.hamster.hunger < HUNGER_MAX && S.pets.hamster.hunger >= HUNGER_SLOW_BELOW - 2, '吃饱后缓降仍在果腹线附近');
  // 断粮：-0.4/s；低于果腹线饿肚子（此时加成失效、经验停摆是既有休战语义）
  S.petFood = 0;
  S.pets.hamster.hunger = 70; S.pets.hamster.exp = 0;
  P.gainPetExp(25);
  assert.equal(Math.round(S.pets.hamster.hunger * 10) / 10, 60, '断粮 25s 掉 10 点（70→60）');
  const expAtStarve = S.pets.hamster.exp;
  P.gainPetExp(2);
  assert.equal(S.pets.hamster.exp, expAtStarve, '断粮休战：经验停摆（加成失效语义保留）');
  // 濒死倒计时 → 饿死：卡面消失、activePets 清除
  S.pets.hamster.hunger = 0; S.pets.hamster.starveSec = 0;
  P.gainPetExp(STARVE_DEATH_SEC + 1);
  assert.equal(S.pets.hamster, undefined, '濒死倒计时耗尽 → 饿死');
  assert.ok(!S.activePets.includes('hamster'), '出战列表清除');
  // 重新购买解锁：同名宠物可再买回，且满饥饿上线
  S.pt = 1000;
  assert.equal(P.buyPet({ id: 'hamster', icon: '🐀', name: '庭鼠', price: 10, tier: 1 }), true, '死后可重新购买');
  assert.equal(S.pets.hamster.hunger, HUNGER_MAX, '新伙计吃饱上线');
});

test('P10 v4.6.42「饿了才吃」：petEatingUpkeepPerSec 只统计果腹线以下；pt:upkeep 流只按进食窗口扣粮', async () => {
  base();
  S.petFood = 500;
  S.pets.hamster.hunger = 80; // 果腹线上
  assert.equal(P.petEatingUpkeepPerSec(), 0, '果腹线上：进食维持为 0（不耗粮）');
  S.pets.hamster.hunger = 40; // 跌破果腹线
  assert.equal(P.petEatingUpkeepPerSec(), 0, 'v4.6.45 一口吃饱：进食是离散事件，连续维持恒 0（粮食在 gainPetExp 内一次扣清）');
  // 流接线源码守卫：pt:upkeep 用 petEatingUpkeepPerSec，不再是全量 petUpkeepTotalPerSec
  const fs = await import('node:fs');
  const path = await import('node:path');
  const flow = fs.readFileSync(path.join(process.cwd(), 'src', 'systems', 'resourceFlows.js'), 'utf8');
  assert.ok(/petEatingUpkeepPerSec\(\)/.test(flow), 'pt:upkeep 流改用进食窗口口径');
  assert.ok(!/petUpkeepTotalPerSec\(\)/.test(flow), '不再按全量维持扣粮');
  // 卡面：状态词收敛（v3.12.15 解释撤除 → v3.13.1 待食/常驻整词撤除，idle 不显示状态行）
  const petsSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'modules', 'pets.js'), 'utf8');
  assert.ok(!/'待食'/.test(petsSrc), '「待食」状态词已撤（v3.13.1，idle 不显示状态行）');
  assert.ok(!/待食 ·|进食中…|一口吃饱）/.test(petsSrc), '解释文案已撤除（进 wiki）');
  assert.ok(/const take = Math\.min\(need, S\.petFood \|\| 0\);/.test(petsSrc), '饿了 → 一次性吃饱（粮食单点扣清）');
});

test('P7 饥饿纯函数与卡面展示', () => {
  assert.equal(hungerState(100), 'full');
  assert.equal(hungerState(60), 'full', '果腹线含边界');
  assert.equal(hungerState(59), 'hungry');
  assert.equal(hungerState(0), 'dying');
  const src = readFileSync(new URL('../src/modules/pets.js', import.meta.url), 'utf8');
  assert.ok(/data-food-bar=/.test(src), '卡面粮食进度条');
  assert.ok(/>经验 \$\{xpPct\}%</.test(src), '经验百分比写进进度条');
  assert.ok(!/data-hunger=/.test(src), '卡面不再显示果腹度文字行');
  assert.ok(!/pet-eta/.test(src), '「可升级/升级 Xs」文字行已删除');
  assert.ok(!/'待食'/.test(src), 'v3.13.1：待食状态词整词撤除（idle 不显示状态行）');
  assert.ok(!/待食 · 饿了才进食/.test(src), 'v3.12.15：待食解释文案撤除');
  assert.ok(!/维持 -\$\{upk\.toFixed\(2\)\} PT\/s/.test(src), '不再显示 PT 维持');
});

test('P8 自动买粮（AI 基础动作）：注册表一行 + 执行器（半仓补粮、满仓停）', async () => {
  const reg = await import('../src/core/aiActionRegistry.js');
  const feed = reg.AI_ACTIONS.find(a => a.id === 'feed');
  assert.ok(feed, '注册表有 feed 动作');
  assert.equal(feed.switchKey, 'autoFeed');
  assert.equal(feed.group, 'basic');
  assert.ok(reg.AI_CREW_REQUIRED_IDS.includes('feed') && reg.ALL_OFF_SWITCH_KEYS.includes('autoFeed'), '占编/总闸派生清单收编');
  const aisrc = readFileSync(new URL('../src/modules/ai.js', import.meta.url), 'utf8');
  assert.ok(/feed\(ctx, workers\)/.test(aisrc), '执行器存在');
  assert.ok(/petFoodCap\(\) \* 0\.5/.test(aisrc), '半仓线');
  // v4.6.33 反馈：自动买粮需购买激活（与自动购建同款）——前置含 autoFeedUnlocked
  assert.ok(/feed: \(\) => !!\(S\.ai && S\.ai\.autoFeedUnlocked && Object\.keys\(S\.pets \|\| \{\}\)\.length > 0\)/.test(aisrc), '前置：已激活 ∧ 养了异兽才可用');
  assert.ok(/export function activateAutoFeed\(\)/.test(aisrc) && /aiAutoFeed/.test(aisrc), '激活函数与配置读取');
  const regsrc = readFileSync(new URL('../src/core/aiActionRegistry.js', import.meta.url), 'utf8');
  assert.ok(/购买激活后：每游戏天检查一次/.test(regsrc), '注册表描述注明需购买激活 + 天级节流（v4.6.44）');
  assert.ok(/crewMax: Infinity, cadence: 'decision'/.test(regsrc), 'v4.6.44：买粮不限制绑定人数');
  assert.ok(/feedIntervalDays: 1,/.test(readFileSync(new URL('../src/data/balance.js', import.meta.url), 'utf8')), '节流常量 = 每游戏天一次');
  assert.ok(/feedTimer == null\? |feedTimer == null\)/.test(aisrc) || /ai\.feedTimer == null/.test(aisrc), '首次检查立即执行（feedTimer 未初始化 = 到期）');
  assert.ok(/自动买粮：\$\{lastName\}×\$\{added\}/.test(aisrc), '日志聚合单条「自动买粮：商品名×入仓量」（v4.6.44）');
  const shopsrc = readFileSync(new URL('../src/modules/shop.js', import.meta.url), 'utf8');
  assert.ok(/data-auto-feed-activate/.test(shopsrc) && /autoFeedActivable\(\)/.test(shopsrc), 'RP 商店有激活卡（二次确认走 activable）');
  const state = readFileSync(new URL('../src/state.js', import.meta.url), 'utf8');
  assert.ok(/autoFeed: false, autoFeedUnlocked: false/.test(state), '默认关闭且未激活');
});
