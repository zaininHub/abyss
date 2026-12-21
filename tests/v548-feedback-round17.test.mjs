// v5.4.8 反馈轮：自动购建改买仓储区建筑 / 超验按钮改「升级」/ 虔诚建筑无软上限并优化效果
import test from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

globalThis.localStorage = {
  _d: {}, getItem(k) { return this._d[k] ?? null; },
  setItem(k, v) { this._d[k] = String(v); }, removeItem(k) { delete this._d[k]; },
};

const srcRoot = join(process.cwd(), 'src');
const read = (p) => readFileSync(join(srcRoot, p), 'utf8');

const { S } = await import('../src/state.js');
const AI = await import('../src/modules/ai.js');
const REG = await import('../src/core/aiActionRegistry.js');
const REL = await import('../src/data/religions.js');

AI.setAiLogFn(() => {});

function reset(over = {}) {
  const { assistants = 0, reserve = 0.1, ...stateOver } = over;
  Object.assign(S, {
    tech: { ai_core: true, auto_tech: true },
    ep: 1e12, rp: 1e9, es: 0, dm: 0, pt: 0, faith: 0,
    allTimeEp: 1e12, upgrades: {}, buildings: {}, milesDone: {}, rpTheories: {},
    cultists: [{ id: 1, name: '夹具线程', output: 10, mood: '正常', moodTimer: 60,
      level: 1, xp: 0, leader: false, boundTo: null }],
    projects: [], unlockedBuildings: {}, corruption: 0,
    delve: { up: {} }, relics: {}, policies: {}, resDiscovered: {},
    devotion: 0, transcend: 0, secretSanctums: {}, religion: { unlocked: true, seal: 0, temple: 0 },
  }, stateOver);
  Object.assign(S.ai, {
    feedTimer: null, autoUpgrade: false, autoHire: false, autoClaim: false,
    autoBuild: false, autoTech: false, autoBuildUnlocked: true,
    reserve, timer: 0, assistants, crew: {}, actionCounts: {}, _stallWarnAt: 0,
  });
}

test('v548-1 自动购买仓储区建筑：只买主商店仓储区升级，不碰设施区 V21 建筑', () => {
  reset({ assistants: 2 });
  AI.setAiSwitch('autoBuild', true);
  AI.setCrew('build', 2);
  assert.equal(AI.tickAI(150), true, '首次决策周期即可购买');
  const ids = Object.keys(S.upgrades);
  const total = Object.values(S.upgrades).reduce((a, b) => a + b, 0);
  assert.equal(total, 2, '2 名助手共买 2 级');
  for (const id of ids) {
    assert.ok(!['rp_distill', 'faith_vault', 'atrium', 'faith_temple', 'pit_garage', 'infinite_delve', 'race_mem_cap'].includes(id), `不应购买非仓储区项 ${id}`);
  }
  assert.equal(Object.keys(S.buildings).length, 0, '设施区建筑保持不动');
  assert.equal(AI.actionCounts().build, 2);
  assert.equal(S.upgrades.rp_vault, undefined, '未解锁的仓储区扩容不买');
  assert.equal(S.upgrades.dm_vault, undefined, '未解锁的仓储区扩容不买');
  assert.equal(S.upgrades.pt_vault, undefined, '未解锁的仓储区扩容不买');
});

test('v548-2 自动购买仓储区建筑：EP 不够时不买，且文案改名同步到注册表与商店', () => {
  reset({ assistants: 2, ep: 1 });
  AI.setAiSwitch('autoBuild', true);
  AI.setCrew('build', 1);
  AI.tickAI(150);
  assert.deepEqual(Object.keys(S.upgrades), [], 'EP 不足不购买');
  assert.equal(REG.actionById('build').name, '自动购建');
  assert.equal(REG.actionById('build').tipLabel, '自动购买仓储区');
  const shop = read('modules/shop.js');
  assert.ok(shop.includes('🛠 自动购建'), '激活卡名称已还原');
  assert.ok(!shop.includes('自动购买仓储区建筑'), '悬浮文案已改为自动购买仓储区');
});

test('v548-3 超验按钮改为升级，且宗教不再有软上限', () => {
  const rel = read('modules/religions.js');
  const data = read('data/religions.js');
  const wiki = read('data/wiki.js');
  assert.match(rel, /data-religion-transcend="1"[\s\S]{0,200}>升级<\/button>/);
  assert.ok(!rel.includes('>超验</button>'), '按钮文案已改');
  assert.ok(!data.includes('devSoftCap'), '虔诚全局加成不再有软上限字段');
  assert.ok(!data.includes('devCap'), '黑曜圣所不再抬软上限');
  assert.ok(!wiki.includes('进入软上限') && !wiki.includes('加成软上限') && !wiki.includes('软上限 +10%'), 'wiki 不再描述黑曜圣所软上限');
  assert.ok(!rel.includes('0.10 * secretSanctumLv'), '星辰回廊不再硬编码 10%');
  assert.ok(!/1\.5\/座/.test(wiki), '虚空祭坛 wiki 文案不再硬编码 1.5');
});

test('v548-4 虔诚建筑效果：黑曜/星辰/虚空均按新数值生效，且隐密圣学有座数上限', () => {
  assert.equal(REL.PRAISE.devSoftCap, undefined);
  reset({ devotion: 1e6 });
  const base = REL.devotionMult();
  assert.ok(Math.abs(base - (1 + Math.sqrt(1e6) * REL.PRAISE.devPerSqrt)) < 1e-9, '无软上限：直接线性叠加');
  S.secretSanctums = { black_sanctum: 2 };
  const boosted = REL.devotionMult();
  assert.ok(Math.abs(boosted - (1 + Math.sqrt(1e6) * REL.PRAISE.devPerSqrt * (1 + 0.15 * 2))) < 1e-9, '黑曜圣所 +15%/座');

  reset({ religion: { unlocked: true, seal: 0, temple: 0 }, secretSanctums: {} });
  const cap0 = REL.faithCap();
  S.secretSanctums = { void_altar: 2 };
  const cap2 = REL.faithCap();
  assert.ok(Math.abs(cap2 - Math.round(cap0 * (1 + 1.0 * 2))) <= 1, '虚空祭坛 +100%/座');
  assert.equal(REL.secretSanctumFactor('star_hall'), 1, '未持有星辰回廊乘区为 1');
  S.secretSanctums = { star_hall: 3 };
  assert.equal(REL.secretSanctumFactor('star_hall'), 1 + 0.20 * 3, '星辰回廊 +20%/座');

  // 隐密圣学上限：超过 maxLv 的存档按上限钳制，避免数值无限膨胀
  for (const s of REL.SECRET_SANCTUMS) {
    assert.ok(s.maxLv > 0, `${s.name} 应配置座数上限`);
    S.secretSanctums = { [s.id]: s.maxLv + 100 };
    assert.ok(
      Math.abs(REL.secretSanctumFactor(s.id) - (1 + s.fx.v * s.maxLv)) < 1e-9,
      `${s.name} 加成按上限钳制`,
    );
    assert.equal(REL.secretSanctumMaxed(s.id), true, `${s.name} 达到上限`);
  }
  assert.ok(!REL.SECRET_SANCTUMS.some(s => s.desc.includes('最多')), '圣学说明不再展示座数上限文案');
  const wiki = readFileSync(new URL('../src/data/wiki.js', import.meta.url), 'utf8');
  assert.ok(!/黑曜圣所乘区[^<]*最多/.test(wiki), 'wiki 黑曜圣所不再展示「最多 N 座」');
});
