// v5.2.5（用户 12-12）：「去除宗教的建造队列，直接做进度条」——
//   购买仍然是「付款即扣、完工才生效」，但不再是队列：同一时间只有一处工地，
//   进度走 core/timed.js（S.gameMs 游戏时钟），面板给星际探索同款进度条 + 「剩余 X 天」按钮。
// 旧 5.3 队列（S._purchaseQueues.religion）留下的一次性迁移：剩余天数原样折成工地，不白送进度。
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.document = { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: () => ({ style: {}, classList: { add() {}, remove() {} } }), body: { classList: { add() {}, remove() {} } }, addEventListener() {} };
globalThis.window = { addEventListener() {} };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.performance = { now: () => Date.now() };
globalThis.requestAnimationFrame = () => 0;

const { S, defaultState } = await import('../src/state.js');
const R = await import('../src/modules/religions.js');
const { secretSanctumCost } = await import('../src/data/religions.js');
const { MS_PER_DAY } = await import('../src/core/time.js');

function fresh() {
  const d = defaultState();
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, d);
  S.religion = { unlocked: true, temple: 0, seal: 0, templeOff: false };
  S.upgrades = {};
  S.faith = 1e9;
  S.ep = 1e12;
  S.riftEmber = 0;
  S.gameMs = 1; // 游戏时钟起点：timed 一律读 gameNow
  return S;
}
function advanceDays(n) { S.gameMs = (Number(S.gameMs) || 1) + n * MS_PER_DAY; }

test('圣所：付款即扣 EP，完工前等级不变，满工期后才 +1', () => {
  fresh();
  const ep0 = S.ep;
  const r = R.buyTemple();
  assert.equal(r.ok, true, '应开工成功');
  assert.equal(S.religion.temple, 0, '完工前等级不变');
  assert.ok(S.ep < ep0, '开工即扣 EP');
  assert.equal(R.religionBusy('temple'), true, '工地应记在圣所这一项上');
  advanceDays(0.1); R.stepReligionWork();
  assert.equal(S.religion.temple, 0, '未到点不结算');
  advanceDays(1); R.stepReligionWork();
  assert.equal(S.religion.temple, 1, '到点 +1 级');
  assert.equal(R.religionWork(), null, '结算后工地清空');
});

test('一处工地：第二笔购买被拒（另一处仍在施工），且不扣费', () => {
  fresh();
  assert.equal(R.buyTemple().ok, true);
  const epAfter = S.ep;
  const denied = R.buyTemple();
  assert.equal(denied.ok, false);
  assert.equal(denied.reason, '另一处仍在施工');
  assert.equal(S.ep, epAfter, '被拒绝时不扣费');
});

test('圣印升级：扣 FP，满工期后 +1 级', () => {
  fresh();
  const fp0 = S.faith;
  const r = R.upgradeSeal();
  assert.equal(r.ok, true);
  assert.equal(S.religion.seal, 0, '完工前等级不变');
  assert.ok(S.faith < fp0, '开工即扣 FP');
  advanceDays(0.3); R.stepReligionWork();
  assert.equal(S.religion.seal, 1);
});

test('隐密圣学：消耗 FP，不消耗余烬', () => {
  fresh();
  S.chapter = 6;
  S.transcend = 1;
  S.devotion = 100;
  S.riftEmber = 0;
  const cost = secretSanctumCost('black_sanctum');
  S.faith = cost;
  const r = R.buySecretSanctum('black_sanctum');
  assert.equal(r.ok, true, '余烬为 0 也能购买（只吃 FP）');
  assert.equal(S.riftEmber, 0, '不扣余烬');
  assert.equal(S.faith, 0, '扣光 FP');
  assert.equal(R.religionBusy('sanctum', 'black_sanctum'), true, '工地按 id 对上具体圣学');
  assert.equal(R.religionBusy('sanctum', 'void_altar'), false, '其他圣学不是当前工地');
  advanceDays(0.6); R.stepReligionWork();
  assert.equal(S.secretSanctums.black_sanctum, 1);
});

test('唤醒：宗教尚未解锁时工地照样能到点（结算挂在解锁早退之前）', () => {
  fresh();
  S.religion = { temple: 0, seal: 0, templeOff: false }; // 未解锁态
  S.upgrades = { reserve_bin: 3, storage: 3 };
  S.resDiscovered = { rp: true };
  S.chapter = '12';
  assert.equal(R.canUnlockReligion(), true, '前置应达标');
  const r = R.unlockReligion();
  assert.equal(r.ok, true, '唤醒应开工');
  assert.equal(R.religionBusy('unlock'), true);
  advanceDays(0.6);
  R.stepReligionWork(); // tickReligion 在解锁早退前调它（此处直接验语义）
  assert.equal(S.religion.unlocked, true, '0.5 天后宗教解锁');
  assert.equal(R.religionWork(), null, '工地清空');
});

test('旧队列迁移：第一项折成工地，剩余天数保留、不白送进度', () => {
  fresh();
  S.gameMs = 10 * MS_PER_DAY;
  S._purchaseQueues = {
    religion: { size: 1, items: [{ itemId: 'temple', days: 1, remaining: 0.4, payload: { kind: 'religion', action: 'temple' } }] },
  };
  assert.equal(R.migrateReligionWork(), true, '应发生迁移');
  assert.equal(S._purchaseQueues.religion.items.length, 0, '旧队列清空（宗教是唯一使用者，队列退役）');
  const w = R.religionWork();
  assert.ok(w, '迁移后应有一处工地');
  assert.equal(w.action, 'temple');
  assert.equal(w.durDays, 1);
  const remain = (w.startMs + w.durDays * MS_PER_DAY - S.gameMs) / MS_PER_DAY;
  assert.ok(Math.abs(remain - 0.4) < 1e-6, `剩余应保留 0.4 天（实际 ${remain.toFixed(3)}）`);
});

// ===== 源码守卫：队列字样下线 / 施工条用星际范本（条全宽 + 剩余天数进按钮）=====
import { readFileSync } from 'fs';
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const relSrc = stripComments(readFileSync(new URL('../src/modules/religions.js', import.meta.url), 'utf8'));
const cssSrc = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');

test('面板不再出现「建造队列」，施工走单项工地 + 进度条', () => {
  assert.ok(!/建造队列/.test(relSrc), '宗教面板不应再出现「建造队列」字样');
  assert.ok(!/religionQueue|queueSummary|canEnqueue/.test(relSrc), '宗教不应再读写 purchaseQueue');
  assert.ok(/religionWorkBar\('temple'\)/.test(relSrc), '圣所行应挂施工进度条');
  assert.ok(/data-rel-work-eta/.test(relSrc), '施工中的按钮应带剩余天数刷新锚点');
});

test('残页/战线进度条：全宽条 + 剩余天数进按钮（星际范本），三页同模板', () => {
  assert.ok(/data-chron-eta="\$\{def\.id\}"/.test(relSrc), '寻访/推进中的剩余天数应挂在按钮上');
  // 战线推进任务的刷新口径必须指向 stepTask（旧版误写成 search，条永不刷新）
  assert.ok(/data-chron-bar-kind="step"/.test(relSrc), 'stepTask 进度条应标注 step');
  assert.ok(!/data-chron-bar-kind="search"[\s\S]{0,80}stepTask/.test(relSrc), '不得把 stepTask 标成 search');
});

test('战线拍点串行展示：只露当前一拍，删「——推进中」', () => {
  assert.ok(/if \(st === 'pending' && shownStepId && step\.id !== shownStepId\) return ''/.test(relSrc),
    '未轮到的 pending 拍不应渲染');
  assert.ok(/const shownStepId = activeTask \? activeTask\.stepId : nextPending && nextPending\.id/.test(relSrc),
    '推进中/下一拍只能有一条');
  assert.ok(!/——推进中/.test(relSrc), '推进中字样应删除');
});

test('gd-bar-row 不再用 flex:1 1 100%（纵向容器里会塌成 0 高）', () => {
  assert.ok(/\.gd-bar\.gd-bar-row\s*\{[^}]*flex:\s*0 0 auto/.test(cssSrc), 'gd-bar-row 应改为不参与 flex 分配');
  assert.ok(!/\.gd-bar\.gd-bar-row\s*\{[^}]*flex:\s*1 1 100%/.test(cssSrc), '旧写法会让条高度归零');
});
