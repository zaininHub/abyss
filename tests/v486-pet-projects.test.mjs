// v4.6.32 反馈④：任务板新增异兽相关任务（加餐时光 / 囤粮计划 / 陪伴散步）
//
// 用户 m09036：任务版中增加一些相关的异兽任务。
// 守住四件事：
//   A. 数据：pt 资源下新增 petfeed/petfood/petcare 三类（gate: petsOwned）；
//   B. 门控：没有异兽时绝不刷出（availableResKinds 过滤）；
//   C. 生成：goal 口径（投喂 1-2、囤粮 1-3、陪伴=窗口游戏秒的 30%~60%）、base 快照走 _petActs；
//   D. 推进：真实行为（买口粮 / 投喂零食 / 出战有粮挂机）驱动进度，能达成。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

globalThis.document = { getElementById: () => null, createElement: () => ({ style: {}, classList: { add() {}, remove() {} } }), body: { classList: { add() {}, remove() {} } }, addEventListener() {} };
globalThis.window = { addEventListener() {} };
globalThis.performance = globalThis.performance || { now: () => Date.now() };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, clear() {} };

const { RES_PROJECTS } = await import('../src/data/projects.js');
const { S } = await import('../src/state.js');
const projects = await import('../src/modules/projects.js');
const pets = await import('../src/modules/pets.js');
const { GAME_SEC_PER_REAL } = await import('../src/core/time.js');

const srcRoot = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const read = p => readFileSync(join(srcRoot, p), 'utf8');

test('A. 数据：pt 下三类异兽任务，全部带 petsOwned 门控', () => {
  for (const [metric, name] of [['petfeed', '加餐时光'], ['petfood', '囤粮计划'], ['petcare', '陪伴散步']]) {
    const k = RES_PROJECTS.pt.kinds[metric];
    assert.ok(k, `pt.kinds.${metric} 存在`);
    assert.equal(k.name, name);
    assert.equal(k.gate, 'petsOwned', `${metric} 只对已拥有异兽的玩家出现`);
  }
});

test('B. 门控：无异兽不刷出、有异兽才进池', () => {
  S.upgrades = { pt_vault: 1 }; // anchorDone('pt')
  S.pets = {};
  let keys = projects.availableResKinds().map(k => `${k.key}.${k.metric}`);
  assert.ok(!keys.includes('pt.petfeed') && !keys.includes('pt.petfood') && !keys.includes('pt.petcare'), '无异兽不进池');
  S.pets = { hamster: { level: 1, exp: 0, hunger: 100 } };
  keys = projects.availableResKinds().map(k => `${k.key}.${k.metric}`);
  assert.ok(keys.includes('pt.petfeed') && keys.includes('pt.petfood') && keys.includes('pt.petcare'), '有异兽进池');
});

// 夹具：最小局面（PT 可花钱、异兽一只、进度/行为计数干净）
function withPetFixture(fn) {
  const saved = {
    upgrades: S.upgrades, pets: S.pets, pt: S.pt, petFood: S.petFood, petSnack: S.petSnack,
    petSilo: S.petSilo, projects: S.projects, _petActs: S._petActs, _projOnce: S._projOnce,
    activePets: S.activePets, projectsDone: S.projectsDone, ptAutoHatch: S.ptAutoHatch, ptDistillOn: S.ptDistillOn,
    petlandLv: S.petlandLv, ptHatchLv: S.ptHatchLv, petXpUntil: S.petXpUntil,
  };
  try {
    S.upgrades = { pt_vault: 1, petland: 1 };
    S.pets = { hamster: { level: 1, exp: 0, hunger: 100 } };
    S.activePets = ['hamster'];
    S.pt = 100000;
    S.petFood = 0; S.petSnack = 0;
    S.petSilo = { foodLv: 0, snackLv: 0 };
    S.projects = []; S._petActs = { feed: 0, food: 0, care: 0 }; S._projOnce = {};
    S._clickTutorialDone = true; // 跳过新手任务分支（spawnProject 首刷固定出「深渊初探」）
    fn();
  } finally {
    Object.assign(S, saved);
  }
}

test('C. 生成：goal 口径与 base 快照（_petActs 基准）', () => {
  withPetFixture(() => {
    // 把随机数钉到「异兽任务」在池中的位置，逐个验证
    for (const metric of ['petfeed', 'petfood', 'petcare']) {
      S.projects = []; S._petActs = { feed: 3, food: 5, care: 123 };
      const keys = projects.availableResKinds().map(k => `${k.key}.${k.metric}`);
      const idx = keys.indexOf(`pt.${metric}`);
      assert.ok(idx >= 0, `${metric} 在池中`);
      const realRandom = Math.random;
      Math.random = () => idx / keys.length + 1e-9; // 钉到该项
      try {
        assert.equal(projects.spawnProject(), true);
      } finally { Math.random = realRandom; }
      const p = S.projects[S.projects.length - 1];
      assert.equal(p.metric, metric, `刷出的是 ${metric}`);
      assert.equal(p.type, 'res');
      assert.equal(p.base, metric === 'petfeed' ? 3 : metric === 'petfood' ? 5 : 123, 'base 快照 = _petActs 当前值');
      if (metric === 'petfeed') assert.ok(p.goal >= 1 && p.goal <= 2, '投喂目标 1-2 次');
      if (metric === 'petfood') assert.ok(p.goal >= 1 && p.goal <= 3, '囤粮目标 1-3 次');
      if (metric === 'petcare') assert.ok(p.goal >= 600, '陪伴目标下限 600 游戏秒');
    }
  });
});

test('D. 推进：真实行为驱动进度并可达成', () => {
  withPetFixture(() => {
    // 囤粮：买鲜肉箱一次 → petfood 任务 +1
    S.projects = []; S._petActs = { feed: 0, food: 0, care: 0 };
    const keys = projects.availableResKinds().map(k => `${k.key}.${k.metric}`);
    const idx = keys.indexOf('pt.petfood');
    const realRandom = Math.random;
    Math.random = () => idx / keys.length + 1e-9;
    try { projects.spawnProject(); } finally { Math.random = realRandom; }
    const pf = S.projects.find(p => p.metric === 'petfood');
    assert.ok(pf, 'petfood 任务已刷出');
    pets.tickProjects ? projects.tickProjects() : null;
    assert.equal(pf.progress, 0);
    S._petBuys = { dry: 30 }; // v4.8.10：先买够干粮袋才解锁鲜肉箱
    const bought = pets.buyFoodGoods('meat'); // +300 口粮
    assert.ok(bought && bought.ok);
    projects.tickProjects();
    assert.ok(pf.progress >= 1, `囤粮计数入进度（progress=${pf.progress}）`);
    if (pf.goal === 1) assert.equal(pf.status, 'pending', '目标 1 次时买一箱即达成');
  });
  withPetFixture(() => {
    // 投喂：卡面「投喂」（feedPet）→ petfeed +1（v4.6.38 m09922 消费唯一入口）
    S.projects = []; S._petActs = { feed: 0, food: 0, care: 0 };
    const keys = projects.availableResKinds().map(k => `${k.key}.${k.metric}`);
    const idx = keys.indexOf('pt.petfeed');
    const realRandom = Math.random;
    Math.random = () => idx / keys.length + 1e-9;
    try { projects.spawnProject(); } finally { Math.random = realRandom; }
    const task = S.projects.find(p => p.metric === 'petfeed');
    S.petSnack = 5;
    assert.ok(pets.feedPet('hamster'), '投喂成功');
    projects.tickProjects();
    assert.ok(task.progress >= 1, `投喂计数入进度（progress=${task.progress}）`);
  });
  withPetFixture(() => {
    // 陪伴：出战挂 30 现实秒 → care += 30 × 144 游戏秒（v4.8.14 修正单位：目标按游戏秒，进度也按游戏秒）
    S.projects = []; S._petActs = { feed: 0, food: 0, care: 0 };
    const keys = projects.availableResKinds().map(k => `${k.key}.${k.metric}`);
    const idx = keys.indexOf('pt.petcare');
    const realRandom = Math.random;
    Math.random = () => idx / keys.length + 1e-9;
    try { projects.spawnProject(); } finally { Math.random = realRandom; }
    const task = S.projects.find(p => p.metric === 'petcare');
    assert.ok(task, 'petcare 任务已刷出');
    S.petFood = 100;
    pets.gainPetExp(30); // 出战：care += 30 × GAME_SEC_PER_REAL
    projects.tickProjects();
    const expect = 30 * GAME_SEC_PER_REAL;
    assert.equal(task.progress, expect, `陪伴时长入进度（progress=${task.progress}，应 ${expect}）`);
  });
});

test('E. 源码守卫：state 默认值 / RUN 重置清单 / kindGate', () => {
  const st = read('state.js');
  assert.ok(/_petActs: \{ feed: 0, food: 0, care: 0 \}/.test(st), 'defaultState 有 _petActs');
  const schema = read('core/stateSchema.js');
  assert.ok(schema.includes("'_petActs'"), 'stateSchema RUN 重置清单含 _petActs');
  const pj = read('modules/projects.js');
  assert.ok(/kind\.gate === 'petsOwned'/.test(pj), 'kindGate 判定 petsOwned');
  assert.ok(/petActBase|petActCur/.test(pj), '快照口径函数存在');
});
