// v4.6.66 宗教内容优化（用户 12-05 八条）——数据与渲染口径：
//   招募改 FP 消耗 / 团结→忠诚加成 / 建筑对抗属性并入投喂收益 / 线内对抗两阵营门控 / 宗室区只留总览
import { test } from 'node:test';
import assert from 'node:assert/strict';

// ── stub 环境（先于任何 src import） ──
globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {}, clear: () => {} };
globalThis.window = { addEventListener() {} };
globalThis.requestAnimationFrame = () => {};

const { BUILDINGS, RIVALRY, UNITY_LOYALTY_PER_POINT } = await import('../src/data/faithBuildings.js');
const { DUTY } = await import('../src/data/faithCampaigns.js');
const {
  ensureChron, ensureBuildings, recruitPilgrim, loyal, loyaltyPerSecOf,
  unityOf, chipMult, rallyChipsOf, feedChips,
} = await import('../src/modules/faithChronicle.js');
const { SEC_PER_DAY } = await import('../src/core/time.js');
const state = await import('../src/state.js');
const { S } = state;

function fresh(chapter = 6) {
  const st = state.defaultState();
  for (const k of Object.keys(st)) S[k] = st[k];
  S.chapter = String(chapter);
  S.religion.unlocked = true;
  return S;
}
function establishLine(lineId = 'zhongtu', orgId = 'xuanmen') {
  const chron = ensureChron();
  chron.lines[lineId] = {
    days: 999, pages: 3, nextAt: 0, eraState: 'active', eraIdx: 0,
    steps: { era1: { s1: 'pending', s2: 'pending' } }, lastCh: 4, gateMet: true, ann: 4,
    org: orgId
  };
  return chron;
}
function buildUp(id = 'xuelang', lv = 1) {
  S.religion.buildings[id] = { lv, startedAt: null };
  return S.religion.buildings[id];
}

test('E1 招募改 FP：扣 FP、不扣 EP；FP 不足拒', () => {
  fresh();
  establishLine();
  buildUp('xuelang', 1);
  ensureBuildings();
  S.faith = 1000;
  S.ep = 50;
  const ep0 = S.ep, f0 = S.faith;
  const r = recruitPilgrim('xuanmen');
  assert.equal(r.ok, true, r.reason || '');
  assert.equal(r.cost, 300);
  assert.equal(S.ep, ep0, '招募不再扣 EP');
  assert.equal(S.faith, f0 - 300, '招募扣 FP');
  S.faith = 10;
  const r2 = recruitPilgrim('xuanmen');
  assert.equal(r2.ok, false);
  assert.match(r2.reason, /FP 不足/);
});

test('E2 团结度 → 忠诚产出加成（每点 +1%）', () => {
  fresh();
  establishLine();
  buildUp('xuelang', 2); // unityPerLv=2 → 团结 4
  S.faith = 1000;
  recruitPilgrim('xuanmen');
  const c = S.cultists.find(x => x.org === 'xuanmen');
  assert.equal(unityOf('xuanmen'), 4);
  const base = DUTY.loyaltyPerSec * 2; // tier2（output 8）× 正常心境 × 堂口 lv0
  assert.ok(Math.abs(loyaltyPerSecOf(c) - base * (1 + 4 * UNITY_LOYALTY_PER_POINT)) < 1e-9, '团结加成进忠诚速率');
});

test('E3 发源地建筑「对抗筹码」并入 chipMult（每点 +10%）', () => {
  fresh();
  establishLine();
  ensureBuildings();
  S.religion.orgs.xuanmen = { lv: 0, startedAt: null, chips: 0, wins: 0, epBonus: 0, loyalty: 0 };
  assert.equal(rallyChipsOf('xuanmen'), 0);
  assert.ok(Math.abs(chipMult('xuanmen') - 1) < 1e-9, '无建筑无加成');
  buildUp('xuelang', 1); // chipsPerLv=1
  assert.equal(rallyChipsOf('xuanmen'), 1);
  assert.ok(Math.abs(chipMult('xuanmen') - 1.1) < 1e-9, '建筑 1 点 → +10%');
  S.religion.orgs.xuanmen.lv = 1; // 堂口 +25%
  assert.ok(Math.abs(chipMult('xuanmen') - 1.35) < 1e-9, '堂口 + 建筑叠加');
});

test('E4 线内对抗两阵营门控（源码守卫）：orgs.length >= 2 才渲染对抗区块', async () => {
  const fs = await import('node:fs/promises');
  const src = await fs.readFile(new URL('../src/modules/religions.js', import.meta.url), 'utf-8');
  const i = src.indexOf('rivalryHtml = `');
  assert.ok(i > 0, '应存在线内对抗渲染');
  const head = src.slice(Math.max(0, i - 1200), i);
  assert.match(head, /splitOrg/, '分宗后走玩家 vs NPC 对立组织');
  assert.match(src, /orgs\.length >= 2/, '未分宗时两阵营都解锁才展示线内对抗');
});

test('E5 宗室区块只留总览：组织行两行式、无线程卡、开关在操作组末尾', async () => {
  const fs = await import('node:fs/promises');
  const src = await fs.readFile(new URL('../src/modules/religions.js', import.meta.url), 'utf-8');
  const start = src.indexOf('function dutyHtml(lineId) {');
  const end = src.indexOf('// v4.4.0 P3+P4', start);
  const body = src.slice(start, end);
  assert.ok(body.includes('编制 <b>${n}/${slots}</b> · 堂口'), '堂口/忠诚/团结/对抗在独立信息行');
  assert.ok(!body.includes('crew-card'), '线程卡已移入班组侧宗室子页');
  assert.ok(body.includes('团结 <b>${unity}</b>') && body.includes('对抗 <b data-org-chips="${o.id}">${chips.toFixed(2)}</b>'), '显示团结/对抗总值（对抗 2 位小数）');
  const idxFeed = body.indexOf('data-org-feed');
  const idxRecruit = body.indexOf('data-duty-recruit');
  const idxUpg = body.indexOf('data-org-upg');
  const idxToggle = body.indexOf('data-org-toggle');
  // v4.6.66b（用户 12-05 第 2 条）：运行开关与扩充在组织名行右上角（扩充在开关左侧）；
  //   投喂/招募移到底部操作行（投喂在招募前）。招募按钮显示 FP 单位，扩充按钮显示门槛/工期，效果在 title。
  assert.ok(idxUpg > -1 && idxUpg < idxToggle, '扩充在运行开关左侧、同处组织名行');
  assert.ok(idxFeed > -1 && idxRecruit > idxFeed, '底行操作：投喂 → 招募');
  assert.ok(body.includes('招募 · ${cost} FP'), '招募按钮显示 FP 单位');
  assert.ok(body.includes('扩充（需 ${upgDef.needDuty} 线程 · ${upgDef.days} 天）'), '扩充按钮显示门槛与工期');
  assert.ok(body.includes('title="${upgTip}"') && body.includes('效率+10%/级'), '扩充效果收进悬浮窗');
  assert.ok(!body.includes('data-duty-recall') && !body.includes('data-duty-disband'), '解散入口移除');
});

// v4.6.68（用户 12-05）：投喂按钮一次性消耗完忠诚——线性等价于分次投喂，含零头不浪费。
test('E7 投喂「全部」：一次清空忠诚、含零头、线性等价分次投喂', () => {
  fresh();
  establishLine();
  buildUp('xuelang', 1);
  const mult = chipMult('xuanmen');
  S.religion.orgs.xuanmen = S.religion.orgs.xuanmen || { lv: 0, startedAt: null, wins: 0, epBonus: 0 };
  Object.assign(S.religion.orgs.xuanmen, { loyalty: 483, chips: 0 });
  const r = feedChips('xuanmen', 'all');
  assert.equal(r.ok, true, '全投成功');
  assert.equal(r.cost, 483, '成本=全部忠诚（含零头）');
  assert.equal(Math.round(S.religion.orgs.xuanmen.loyalty), 0, '忠诚清零');
  assert.ok(Math.abs(S.religion.orgs.xuanmen.chips - 483 * mult / RIVALRY.loyaltyPerChip) < 0.01, '对抗值=忠诚÷loyaltyPerChip×chipMult（线性等价）');
  assert.equal(feedChips('xuanmen', 'all').ok, false, '忠诚为 0 时拒绝');
  // 单投语义仍保留（数字 n 按 40/枚）
  Object.assign(S.religion.orgs.xuanmen, { loyalty: 40, chips: 0 });
  const r1 = feedChips('xuanmen', 1);
  assert.equal(r1.ok, true);
  assert.equal(S.religion.orgs.xuanmen.loyalty, 0, '单投消耗 40');
});

test('E6 班组侧宗室子页：tab 文案「宗室」+ 线程卡参考班组卡', async () => {
  const fs = await import('node:fs/promises');
  const src = await fs.readFile(new URL('../src/modules/crew.js', import.meta.url), 'utf-8');
  assert.match(src, /data-sub-tab="faith"[^>]*>宗室<\/button>/, 'tab 文案改为宗室');
  const faithSub = src.slice(src.indexOf('function renderFaithSub'), src.indexOf('// v4.6.66（用户 12-05 第 6 条）：宗教面板'));
  assert.ok(faithSub.includes('crew-card'), '宗室线程用班组卡样式');
  assert.ok(faithSub.includes('c-out') && faithSub.includes('c-sal'), '宗室线程数值着色与班组卡一致（+青 / -红）');
  assert.ok(!faithSub.includes('pil-n'), '班组侧宗室不再显示编制/堂口/忠诚信息行');
  assert.ok(src.includes('crew:switch-subtab'), '宗室页监听招募后自动切子页事件');
});
