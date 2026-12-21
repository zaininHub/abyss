// v5.4.7 第 15 轮反馈回归：
//   相位共鸣改为层数增强；任务面板固定高度；镜像未解锁隐藏；
//   自动买内存按统一两列顺序排；相对论掌握后探索进度概率黄色涌动并加速。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

global.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, clear() {} };
global.window = { addEventListener() {} };

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = p => readFileSync(join(ROOT, p), 'utf8');
const { S } = await import('../src/state.js');
const res = await import('../src/core/resonance.js');
const E = await import('../src/modules/expedition.js');

test('v547-1 相位共鸣增强当前相位效果，不再延长潮汐', () => {
  const base = { chapter: '10', projectsDone: 50, prestige: 0, tidePhase: 0,
    resonance: { enabled: true, layers: 10, focus: 'ep', phase: 0, acc: 0 } };
  assert.ok(Math.abs(res.resonanceEffectMult(base) - 1.10) < 1e-9);
  assert.equal(res.resonanceEffectMult({ ...base, tidePhase: 1 }), 1);
  assert.equal(res.resonanceEffectMult({ ...base, resonance: { ...base.resonance, focus: 'tide', layers: 20 } }), 1.10);
  assert.equal(res.resonanceTideRate(base), 1, '潮汐计时钩子恒 1');
  assert.ok(res.resonanceSummary(base).effectMult);
  const main = read('src/main.js');
  assert.match(main, /S\.tideTimer -= dt;/);
  assert.ok(!main.includes('resonanceTideRate(S)'));
});

test('v547-2 任务面板固定为 3 张任务卡高度并内部滚动', () => {
  const css = read('src/style.css');
  assert.match(css, /#projects \{\s*height: 226px;\s*min-height: 226px;\s*overflow-y: auto;/);
  assert.match(css, /\.side-col > \.projects-panel > #projects \{[^}]*overflow-y: auto;/);
});

test('v547-3 镜像未解锁时隐藏，且选择项不再提旧载具玩法', () => {
  const main = read('src/main.js');
  assert.ok(main.includes("setTabStage(document.getElementById('btn-mirror'), mirrorVisible() ? 'open' : 'hidden')"));
  const mod = read('src/modules/mirror.js');
  assert.ok(!mod.includes('镜像尚未接通'), '不再渲染锁定占位');
  assert.ok(!mod.includes('第8章解锁') && !mod.includes('第9章解锁'), '未解锁议会/战争不摆占位卡');
  const data = read('src/data/mirror.js');
  assert.ok(!data.includes('载具'), '镜像契约不再提旧载具概念');
  assert.ok(data.includes('本局不购入任何探采平台升级'), '契约指向当前探采平台升级');
});

test('v547-4 AI 动作共用一个两列网格，按注册表顺序连续排', () => {
  const ai = read('src/modules/ai.js');
  assert.ok(ai.includes("const actionCards = `${basics}${buildHtml}${techHtml}`;"));
  assert.ok(!ai.includes('advancedHtml'));
  assert.equal((ai.match(/class="ai-action-grid"/g) || []).length, 1, '只有一个动作网格');
  const css = read('src/style.css');
  assert.ok(!css.includes('.ai-action-grid > .ai-action:last-child:nth-child(odd)'), '不再让自动买内存独占整行');
});

test('v547-5 跃迁掌握后探索进度可概率转黄并加速', () => {
  S.rpTheories = { rp_jump: 1 };
  const ex = { galaxyId: 'g1', startDay: 0, durDays: 10, warpNextRoll: 0 };
  const on = E.tickWarpSurge(ex, 0, 1, () => 0);
  assert.equal(on, true);
  assert.equal(ex.warpSurge, true);
  assert.equal(ex.startDay, -1, '涌入期间探索进度加快 1 天');
  assert.equal(ex.warpUntil, 2);
  const end = E.tickWarpSurge(ex, 2, 0, () => 1);
  assert.equal(end, false);
  assert.equal(ex.warpSurge, false);
  const src = read('src/modules/expedition.js');
  assert.ok(src.includes("warpSurge ? 'var(--warn)' : 'var(--cyan)'"), '进度条涌动期转黄');
  assert.ok(src.includes('⚡ 跃迁涌动'), '面板标出涌动状态');
});
