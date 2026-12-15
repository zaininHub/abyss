// v4.8.12 反馈：
//   ① 专用零食按档位「一只一只」解锁：先买够上一只（低档）的专用零食 ×specialStep，
//      下一只（更高档）的专供货架才出现，压住高级异兽的速升节奏；
//   ② 本级经验已满时不可投喂（先升级再喂），卡面投喂按钮灰显并说明原因。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'fs';
globalThis.document = { getElementById: () => null, createElement: () => ({ style: {}, classList: { add() {}, remove() {} } }), body: { classList: { add() {}, remove() {} } }, addEventListener() {} };
globalThis.window = { addEventListener() {} };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.performance = globalThis.performance || { now: () => Date.now() };

const { S, defaultState } = await import('../src/state.js');
const P = await import('../src/modules/pets.js');
const D = await import('../src/data/pets.js');

const src = readFileSync(new URL('../src/modules/pets.js', import.meta.url), 'utf8');

function fresh(pets) {
  Object.assign(S, defaultState());
  S.pt = 1e9;
  S.petFood = 0;
  S.petSnack = 0;
  S.petSilo = { foodLv: 5, snackLv: 5 };
  S.petSnackSpecial = {};
  S._petBuys = { snack: D.PET_GOODS_GATE.special }; // 已买够通用零食，专用货架开张
  S.pets = {};
  for (const id of pets) {
    const def = D.PETS.find(x => x.id === id);
    S.pets[id] = { icon: def.icon, name: def.name, level: 1, exp: 0, gen: 1, tier: def.tier, hunger: 100 };
  }
}

test('S1 专用零食按档位排队：第一只默认解锁，其余需先买够上一只', () => {
  fresh(['hamster', 'cat', 'robot']);
  assert.deepEqual(D.petSpecialChain(S), ['hamster', 'cat', 'robot'], '按档位从低到高排队');
  assert.equal(D.petSpecialUnlocked(S, 'hamster'), true, '第一只默认解锁');
  assert.equal(D.petSpecialUnlocked(S, 'cat'), false, '未买够上一只 → 锁定');
  assert.equal(D.petSpecialUnlocked(S, 'robot'), false);
  // 买够 hamster 专用零食 ×specialStep → 解锁 cat
  for (let i = 0; i < D.PET_GOODS_GATE.specialStep; i++) assert.ok(P.buySnackSpecial('hamster'));
  assert.equal(S._petBuys['sp_hamster'], D.PET_GOODS_GATE.specialStep);
  assert.equal(D.petSpecialUnlocked(S, 'cat'), true, '买够上一只 → 下一只解锁');
  assert.equal(D.petSpecialUnlocked(S, 'robot'), false, '再下一只仍锁定');
});

test('S1b v5.2.5：解锁下一只的份数递增（5/10/15…），不再是固定 5 份', () => {
  fresh(['hamster', 'cat', 'robot']);
  assert.equal(D.petSpecialStep(0), 0, '第一只免费');
  assert.equal(D.petSpecialStep(1), 5, '第二只 5 份');
  assert.equal(D.petSpecialStep(2), 10, '第三只 10 份');
  assert.equal(D.petSpecialStep(3), 15, '第四只 15 份');
  // 买够 5 份 hamster 只解锁 cat；robot 还需要 10 份 cat
  for (let i = 0; i < 5; i++) assert.ok(P.buySnackSpecial('hamster'));
  assert.equal(D.petSpecialUnlocked(S, 'cat'), true);
  for (let i = 0; i < 9; i++) assert.ok(P.buySnackSpecial('cat'));
  assert.equal(D.petSpecialUnlocked(S, 'robot'), false, '9 份还不够（需 10）');
  assert.ok(P.buySnackSpecial('cat'));
  assert.equal(D.petSpecialUnlocked(S, 'robot'), true, '补齐 10 份才解锁下一只');
});

test('S1c v5.3.1：下一只解锁后上一只改买 ×5；未拥有的异兽不解锁', () => {
  fresh(['hamster', 'cat']);
  assert.equal(D.petSpecialBatch(S, 'hamster'), 1, '猫未解锁时庭鼠仍单份');
  for (let i = 0; i < 5; i++) assert.ok(P.buySnackSpecial('hamster'));
  assert.equal(D.petSpecialUnlocked(S, 'cat'), true);
  assert.equal(D.petSpecialBatch(S, 'hamster'), 5, '下一只解锁后上一只变 ×5');
  const bought = S._petBuys['sp_hamster'];
  const stock = S.petSnackSpecial.hamster;
  assert.ok(P.buySnackSpecial('hamster'));
  assert.equal(S._petBuys['sp_hamster'], bought + 5, '一次计入 5 份解锁进度');
  assert.equal(S.petSnackSpecial.hamster, stock + 5, '一次入仓 5 份');
  assert.equal(D.petSpecialBatch(S, 'cat'), 1, '链尾没有下一只，仍单份');
  // 未买入的异兽即使塞了买过计数也不解锁（渲染链不含它）
  S._petBuys['sp_robot'] = 999;
  assert.equal(D.petSpecialUnlocked(S, 'robot'), false);
  assert.equal(P.buySnackSpecial('robot'), false);
});

test('S2 未解锁的专用零食不可购买（不扣 PT、不入仓）', () => {
  fresh(['hamster', 'cat']);
  const pt0 = S.pt;
  assert.equal(P.buySnackSpecial('cat'), false);
  assert.equal(S.pt, pt0, '锁定商品不扣 PT');
  assert.equal((S.petSnackSpecial.cat || 0), 0, '不入专用货架');
});

test('S3 已买过的专用货架不会因后来买入低档异兽被收回', () => {
  fresh(['hamster', 'ghost']);
  for (let i = 0; i < D.PET_GOODS_GATE.specialStep; i++) assert.ok(P.buySnackSpecial('hamster'));
  assert.equal(P.buySnackSpecial('ghost'), true, 'ghost（tier3）在链尾已解锁');
  // 后来买入 cat（tier1）→ 链变为 [hamster, cat, ghost]，但 ghost 买过就永久解锁
  const cat = D.PETS.find(x => x.id === 'cat');
  S.pets.cat = { icon: cat.icon, name: cat.name, level: 1, exp: 0, gen: 1, tier: cat.tier, hunger: 100 };
  assert.deepEqual(D.petSpecialChain(S), ['hamster', 'cat', 'ghost'], '低档插入链前');
  assert.equal(D.petSpecialUnlocked(S, 'ghost'), true, '买过 = 永久解锁');
});

test('S4 本级经验已满不可投喂（不消耗零食、不涨经验）', () => {
  fresh(['hamster']);
  const p = S.pets.hamster;
  p.exp = P.petExpNeed(p.level);
  S.petSnack = 2;
  assert.equal(P.feedPet('hamster'), false, '经验已满 → 拒绝投喂');
  assert.equal(S.petSnack, 2, '零食不被消耗');
  assert.equal(p.exp, P.petExpNeed(p.level), '经验不变');
  // 升级后（经验清零）恢复可投喂
  assert.ok(P.levelUpPet('hamster').ok);
  assert.ok(P.feedPet('hamster'), '升级后可投喂');
});

test('S5 隐藏任务激活时投喂只推进任务，不受「经验已满」限制', () => {
  fresh(['hamster']);
  const p = S.pets.hamster;
  p.exp = P.petExpNeed(p.level); // 极端情况：经验满但任务激活
  p.quest = { total: 3, done: 0, need: 5, prog: 0 };
  S.petSnack = 1;
  const r = P.feedPet('hamster');
  assert.ok(r && r.quest, '任务激活时投喂照常推进任务');
  assert.equal(S.petSnack, 0);
  assert.ok(p.quest.prog > 0, '任务进度推进');
});

test('S6 卡面：专用货架按解锁链渲染，投喂按钮在经验满时灰显', () => {
  assert.match(src, /if \(!petSpecialUnlocked\(S, id\)\) continue;/, '专用货架只渲染已解锁的');
  assert.match(src, /const expFull = !questOn && p\.level < 100 && p\.exp >= xpNeed;/, '经验满判定');
  assert.match(src, /const feedBlocked = expFull \|\| feedStock < batch;/, '经验满与库存不足（不足一次批量）都灰显');
  assert.match(src, /经验已满——先点「升级」再投喂/, '灰显原因进悬浮说明');
  assert.match(src, /S\._petBuys\['sp_' \+ id\]/, '专用零食购买计入逐只解锁计数');
});
