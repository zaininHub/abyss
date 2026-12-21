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
  assert.equal(E.galaxyCost(moon).ep, 7.5e5, '月球 EP 3e4×25');
  assert.equal(E.galaxyCost(moon).rp, 250, '月球 RP 50×5');
  for (const g of E.GALAXIES) {
    assert.equal(E.galaxyCost(g).ep, g.cost.ep * 25, `${g.id} EP 基准 ×25`);
    assert.equal(E.galaxyCost(g).rp, g.cost.rp * 5, `${g.id} RP 基准 ×5`);
  }
  S.colonies = { moon: true };
  assert.equal(E.galaxyCost(moon).ep, Math.round(3e4 * 0.1 * 25), '殖民后 EP 折 still ×0.1');
  assert.equal(E.galaxyCost(moon).rp, Math.round(50 * 0.1 * 5), '殖民后 RP 折仍 ×0.1');
  S.colonies = {};

  // 发射真实扣款：EP 不足按新价拒绝；足够时精确扣新价
  S.chapter = '4';
  S.tech = { ...(S.tech || {}), deep_space: true };
  S.upgrades = { ...(S.upgrades || {}), rp_vault: 1, pt_vault: 1 };
  S.expeditions = [];
  S.ep = 749999; S.rp = 1e4;
  let r = E.launchExpedition('moon');
  assert.equal(r.ok, false);
  assert.match(String(r.reason), /EP 不足/);
  S.ep = 1e7; S.rp = 1e3;
  r = E.launchExpedition('moon');
  assert.equal(r.ok, true, r.reason || '');
  assert.equal(S.ep, 1e7 - 7.5e5, '扣 7.5e5 EP');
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
  assert.ok(rel.includes('对决战绩：胜 ${po.wins || 0} · 负 ${npc.wins || 0}') && rel.includes('对决战绩：${orgs[0].def.name} 胜 ${winsA}'), '胜负读数保留');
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

test('T3 多赛车参赛：单条接力进度条按总工期拉长，完赛接力不倒退，赛车递增价', () => {
  reset({
    chapter: '12', ep: 1e9, dm: 1e6, riftEmber: 0,
    upgrades: { scooter: 1, pit_garage: 1, infinite_delve: 1 },
    resDiscovered: { dm: true }, gameMs: 1 + MS_PER_DAY,
  });
  R.ensureRacing(S);
  const t = DATA.RACE_TIERS[0];
  assert.equal(R.buyRaceCar('f4', S).ok, true);
  assert.equal(R.raceCarCost('f4', S), Math.round(t.carDm * DATA.RACE.carCostGrowth), '第二辆按 1.5 倍涨价');
  assert.equal(R.buyRaceCar('f4', S).ok, true);
  assert.equal(R.raceCarCost('f4', S), Math.round(t.carDm * DATA.RACE.carCostGrowth ** 2), '第三辆继续递增');
  assert.equal(R.startRace('f4', S).ok, true);
  assert.equal(R.startRace('f4', S).ok, true, '第二辆车排队接力');
  assert.equal(R.raceCounts('f4', S).racing, 1, '「比赛中」只数真正在跑的一辆');
  assert.equal(R.raceCounts('f4', S).queued, 1, '接力排队的第二辆单独计数');
  let ps = R.raceProgressSummary('f4', S);
  assert.equal(ps.cars, 2, '在途与排队车都计入总条');
  assert.equal(ps.totalDays, t.raceDays * 2, '多参赛一辆，总工期拉长为一辆的两倍');
  assert.equal(ps.pct, 0);
  assert.equal(R.raceProgressList('f4', S).length, 1, '只有当前在赛的一辆有计时任务');

  // 推进半辆工期：总条显示 25%，不是两辆各 50%
  S.gameMs += (t.raceDays / 2) * MS_PER_DAY;
  let list = R.raceProgressList('f4', S);
  assert.equal(list.length, 1, '兼容旧接口只返回当前在赛的一辆');
  assert.ok(Math.abs(list[0].pct - 50) < 1e-6, '当前在赛车辆自身过半');
  ps = R.raceProgressSummary('f4', S);
  assert.ok(Math.abs(ps.pct - 25) < 1e-6, '总进度按 12 天口径显示 25%');
  assert.ok(Math.abs(ps.remainDays - t.raceDays * 1.5) < 1e-6);
  assert.ok(R.raceProgress('f4', S), '兼容旧接口仍返回一条');

  // 6 天后第一辆完赛，队列中的第二辆接力；总条保持 50%，不回退到 0%
  S.gameMs += (t.raceDays / 2) * MS_PER_DAY;
  R.stepRacing(0, S);
  ps = R.raceProgressSummary('f4', S);
  assert.equal(R.raceCounts('f4', S).rest, 1, '第一辆进入休息');
  assert.equal(R.raceCounts('f4', S).racing, 1, '第二辆开始接力');
  assert.equal(ps.cars, 1);
  assert.equal(ps.totalDays, t.raceDays * 2, '总工期仍是整条接力');
  assert.ok(Math.abs(ps.pct - 50) < 1e-6, '接力后总条不倒退');
  assert.ok(Math.abs(ps.remainDays - t.raceDays) < 1e-6);

  const panel = read('src/modules/racingPanel.js');
  assert.ok(panel.includes('raceProgressSummary(t.id, st)'), '卡片用接力汇总渲染单条进度');
  assert.ok(panel.includes('data-race-bar="${t.id}"'), '每档一条进度条');
  assert.ok(panel.includes('class="race-dash"'), '顶部状态灯与预计余烬');
  assert.ok(!panel.includes('class="race-bars"'), '不再渲染逐车多进度条');
  assert.ok(!read('src/style.css').includes('.race-bars'), '旧多进度条样式已清理');
});

test('T4 档案深度：删「ES 玩法深度节点」标题，研究点式折叠分组 + 随章节逐类显现', () => {
  const src = read('src/modules/prestige.js');
  assert.ok(!src.includes('>ES 玩法深度节点</div>'), '「ES 玩法深度节点」标题已删');
  assert.ok(!src.includes('${n.name} —— ${n.desc}'), '节点行不再用长破折号拼接描述');
  assert.ok(src.includes('title="${n.desc}">${n.name}'), '节点说明收进悬浮 title');
  assert.ok(src.includes('<div class="desc">${n.desc}</div>'), '节点卡片直接展示升级后效果描述');
  assert.ok(!src.includes('data-prg-depth-cat'), '不再使用玩法分类 tab');
  assert.ok(src.includes('class="rp-group-title" data-prg-depth-fold="${g.id}"'), '玩法分类改为研究点式可折叠标题');
  assert.ok(src.includes('class="rp-fold-arrow"'), '分组标题复用研究点折叠箭头');
  assert.ok(src.includes('g.chapter <= chNow'), '分类随章节逐步显现（未到达玩法不显示）');
  assert.ok(src.includes('DEPTH_NODES.filter(x => x.gameplay === g.id)'), '每个分组列出对应玩法的节点');
  assert.ok(src.includes('const dFoldBtn = target.closest(\'[data-prg-depth-fold]\')'), '分组折叠接入点击委托');
  assert.ok(src.includes('JSON.stringify(prgDepthFold)'), '折叠状态进入重渲染签名');
});
