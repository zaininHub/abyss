// v5.2.24（第 7 轮反馈）：
//   ① 星际探索消耗大幅提升：EP ×25、RP ×5，殖民折扣仍 ×0.1；
//   ② 宗教对抗删「供奉筹码…赢面略高」长句；宗室名行删重复「已停用 · 发源地未落成」状态字，
//      宗室开关区分运行中/已停用/未落成（停用确实不耗 FP、不产忠诚）；
//   ③ 多车同时有计时任务时逐车一条进度条（raceProgressList），按剩余天数升序；
//   ④ 档案「深度」子页删「ES 玩法深度节点」标题，按玩法分类 + 随章节逐类显现，说明收进悬浮。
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
const { MS_PER_DAY } = await import('../src/core/time.js');
const E = await import('../src/modules/expedition.js');
const R = await import('../src/modules/racing.js');
const DATA = await import('../src/data/racing.js');
const FC = await import('../src/modules/faithChronicle.js');

function reset(extra = {}) {
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, JSON.parse(JSON.stringify(defaultState())), extra);
}

test('T1 星际探索消耗大幅提升：EP ×25 / RP ×5，殖民折扣保留，发射按新价扣款', () => {
  reset();
  const moon = E.GALAXIES[0];
  assert.equal(E.EXPEDITION_EP_MULT, 25, 'EP 倍率 5→25');
  assert.equal(E.EXPEDITION_RP_MULT, 5, 'RP 同步 ×5');
  assert.equal(E.galaxyCost(moon).ep, 7.5e6, '月球 EP 3e5×25');
  assert.equal(E.galaxyCost(moon).rp, 250, '月球 RP 50×5');
  for (const g of E.GALAXIES) {
    assert.equal(E.galaxyCost(g).ep, g.cost.ep * 25, `${g.id} EP 基准 ×25`);
    assert.equal(E.galaxyCost(g).rp, g.cost.rp * 5, `${g.id} RP 基准 ×5`);
  }
  S.colonies = { moon: true };
  assert.equal(E.galaxyCost(moon).ep, Math.round(3e5 * 0.1 * 25), '殖民后 EP 折 still ×0.1');
  assert.equal(E.galaxyCost(moon).rp, Math.round(50 * 0.1 * 5), '殖民后 RP 折仍 ×0.1');
  S.colonies = {};

  // 发射真实扣款：EP 不足按新价拒绝；足够时精确扣新价
  S.chapter = '4';
  S.tech = { ...(S.tech || {}), deep_space: true };
  S.upgrades = { ...(S.upgrades || {}), rp_vault: 1, pt_vault: 1 };
  S.expeditions = [];
  S.ep = 1e6; S.rp = 1e4;
  let r = E.launchExpedition('moon');
  assert.equal(r.ok, false);
  assert.match(String(r.reason), /EP 不足/);
  S.ep = 1e7; S.rp = 1e3;
  r = E.launchExpedition('moon');
  assert.equal(r.ok, true, r.reason || '');
  assert.equal(S.ep, 1e7 - 7.5e6, '扣 7.5e6 EP');
  assert.equal(S.rp, 1e3 - 250, '扣 250 RP');
  const wiki = read('src/data/wiki.js');
  assert.ok(wiki.includes('EP 按旧口径 ×25、RP ×5'), 'wiki 同步新消耗倍率');
  assert.ok(!wiki.includes('旧口径的 5 倍'), 'wiki 不再写旧倍率');
});

test('T2 宗教文案清理 + 宗室停用/启用/未落成区分', () => {
  const rel = read('src/modules/religions.js');
  const crew = read('src/modules/crew.js');
  assert.ok(!rel.includes('供奉筹码'), '「供奉筹码…」长句已删');
  assert.ok(!rel.includes('赢面略高'), '「赢面略高，但不会一边倒」已删');
  assert.ok(!rel.includes('为自家组织挣声势'), '未分宗同类长句一并清理');
  assert.ok(rel.includes('胜场 ${player.name}') && rel.includes('胜场 ${orgs[0].def.name}'), '胜场读数保留');
  assert.ok(!rel.includes("' · <span class=\"religion-sec-off\">已停用</span>'"), '宗室名行不再重复挂「已停用」');
  assert.ok(!rel.includes("' · <span class=\"religion-sec-off\">发源地未落成</span>'"), '宗室名行不再挂「发源地未落成」');
  assert.ok(!crew.includes('已停用</span>') && !crew.includes('发源地未落成</span>'), '班组宗室只读标题同步去状态字');
  // 开关文案把区别说清：运行中=耗 FP 产忠诚；已停用=不耗不产、点击启用；未落成=禁用
  assert.ok(rel.includes("off ? '已停用：不耗 FP、不产忠诚度；点击启用' : '运行中：消耗 FP、产忠诚度；点击停用'"), '开关悬浮写明停用/启用差异');
  assert.ok(rel.includes("label: live ? (off ? '已停用' : '运行中') : '未落成'"), '未落成不再伪装成运行中');
  assert.match(rel, /data-org-toggle="\$\{o\.id\}"\$\{live \? '' : ' disabled'\}/, '未落成时开关禁用');
  const wiki2 = read('src/data/wiki.js');
  assert.ok(!wiki2.includes('你赢面略高，但不会一边倒'), 'wiki 同步删除「赢面略高」句');
  assert.ok(wiki2.includes('停用</b>后该组织线程不耗 FP、不产忠诚度'), 'wiki 写清宗室停用/启用与未落成的区别');

  // 行为复核：停用 → 不吃 FP、不产忠诚；启用恢复
  reset();
  S.ep = 1e9; S.faith = 0; S.cultists = [];
  S.religion = { ...S.religion, unlocked: true };
  const chron = FC.ensureChron();
  chron.lines.zhongtu = { days: 999, pages: 3, nextAt: 0, eraState: 'active', eraIdx: 0,
    steps: { era1: { s1: 'done', s2: 'pending' } }, lastCh: 4, gateMet: true, ann: 4, org: 'xuanmen' };
  FC.ensureBuildings();
  S.religion.buildings.xuelang = { lv: 3, startedAt: null, startLv: 2 };
  S.religion.orgs.xuanmen = { lv: 0, startedAt: null, chips: 0, wins: 0, epBonus: 0 };
  S.faith = 1000;
  assert.equal(FC.recruitPilgrim('xuanmen').ok, true, '招募成功');
  assert.ok(FC.dutyFpDrainPerSec() > 0, '运行中消耗 FP');
  S.religion.duty.off.xuanmen = true;
  assert.equal(FC.dutyFpDrainPerSec(), 0, '停用后不吃 FP');
  S.faith = 50;
  const loy0 = FC.loyaltyOf('xuanmen');
  FC.stepDuty(1);
  assert.equal(S.faith, 50, '停用后 FP 不扣');
  assert.equal(FC.loyaltyOf('xuanmen'), loy0, '停用后不产忠诚');
  S.religion.duty.off.xuanmen = false;
  assert.ok(FC.dutyFpDrainPerSec() > 0, '启用后恢复耗 FP');
  FC.stepDuty(1);
  assert.ok(FC.loyaltyOf('xuanmen') > loy0, '启用后恢复产忠诚');
});

test('T3 多赛车参赛：逐车进度清单（按剩余天数升序）与面板逐条刷新', () => {
  reset({
    chapter: '12', ep: 1e9, dm: 1e6, riftEmber: 0,
    upgrades: { scooter: 1, pit_garage: 1, infinite_delve: 1 },
    resDiscovered: { dm: true }, gameMs: 1 + MS_PER_DAY,
  });
  R.ensureRacing(S);
  const t = DATA.RACE_TIERS[0];
  assert.equal(R.buyRaceCar('f4', S).ok, true);
  assert.equal(R.buyRaceCar('f4', S).ok, true);
  assert.equal(R.startRace('f4', S).ok, true);
  assert.equal(R.startRace('f4', S).ok, true, '第二辆车也可同时参赛');
  assert.equal(R.raceCounts('f4', S).racing, 2);
  // 推进半个比赛天：两辆车各 50%
  S.gameMs += (t.raceDays / 2) * MS_PER_DAY;
  let list = R.raceProgressList('f4', S);
  assert.equal(list.length, 2, '两辆在赛的车各返回一条进度');
  assert.deepEqual(list.map(x => x.idx).sort(), [0, 1], '逐车 idx 不重复');
  for (const pr of list) assert.ok(Math.abs(pr.pct - 50) < 1e-6, '进度按游戏天走');
  assert.ok(R.raceProgress('f4', S), '兼容旧接口仍返回一条');

  // 让 1 号车更接近完成：排序应把最接近返航的放最前
  S.racing.cars.f4[1].task.startMs -= 3 * MS_PER_DAY; // 剩余天数少 3 天
  list = R.raceProgressList('f4', S);
  assert.equal(list[0].idx, 1, '剩余天数最少的排最前');
  assert.ok(list[0].remainDays < list[1].remainDays);
  assert.equal(R.raceProgress('f4', S).idx, 1, '旧接口返回最快结束的一条');

  const panel = read('src/modules/racingPanel.js');
  assert.ok(panel.includes('raceProgressList(t.id, st)'), '卡片用进度清单渲染');
  assert.ok(panel.includes('data-race-bar="${t.id}:${pr.idx}"'), '每条进度条按 档位:车序号 独立定位');
  assert.ok(panel.includes('class="race-bars"'), '多进度条包进 .race-bars');
  assert.ok(panel.includes('raceProgressList(t.id, st).length'), '结构签名按在途计时车数重建');
  assert.ok(read('src/style.css').includes('.race-bars { display: flex; flex-direction: column; gap: 2px; }'), '多条紧排样式在位');
});

test('T4 档案深度：删「ES 玩法深度节点」标题，按玩法分类 + 随章节逐类显现', () => {
  const src = read('src/modules/prestige.js');
  assert.ok(!src.includes('>ES 玩法深度节点</div>'), '「ES 玩法深度节点」标题已删');
  assert.ok(!src.includes('${n.name} —— ${n.desc}'), '节点行不再铺长描述');
  assert.ok(src.includes('title="${n.desc}">${n.name}'), '节点说明收进悬浮 title');
  assert.ok(src.includes('data-prg-depth-cat="${g.id}"'), '有玩法分类按钮');
  assert.ok(src.includes('g.chapter <= chNow'), '分类随章节逐步显现（未到达玩法不显示）');
  assert.ok(src.includes("DEPTH_NODES.filter(x => x.gameplay === prgDepthCat)"), '只列当前分类的节点');
  assert.ok(src.includes('const dCatBtn = target.closest(\'[data-prg-depth-cat]\')'), '分类切换接入点击委托');
  assert.ok(src.includes('chNow, prgDepthCat || \'\''), '章节/当前分类进入重渲染签名');
});
