// v5.5.0 反馈轮：EP 耗尽预估按游戏天 / 共鸣增益增强减益减弱 / AI 一潮汐一次且多助手多触发
import test from 'node:test';
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const srcRoot = join(process.cwd(), 'src');
const read = (p) => readFileSync(join(srcRoot, p), 'utf8');

const { fmtDepletionEta } = await import('../src/core/format.js');
const { tideMultForPhase } = await import('../src/modules/economy.js');
const { BALANCE } = await import('../src/data/balance.js');
const REG = await import('../src/core/aiActionRegistry.js');

test('v550-1 EP 耗尽预估按游戏天显示（1 游戏天 = 600 秒）', () => {
  assert.equal(fmtDepletionEta(100), '0.17 天');
  assert.equal(fmtDepletionEta(600), '1.00 天');
  assert.equal(fmtDepletionEta(7200), '12.00 天');
  assert.equal(fmtDepletionEta(0), '已耗尽');
});

test('v550-2 相位共鸣：增益放大、减益向无修正收敛', () => {
  const base = { chapter: '10', projectsDone: 50, prestige: 0, tech: {}, resonance: { enabled: true, layers: 20, focus: 'ep', phase: 0, acc: 0 } };
  // 涨潮（ep 1.3，越高越好）：增益放大 m → 1 + (m-1)×boost（boost=1.2）
  assert.ok(Math.abs(tideMultForPhase('ep', 0, { ...base, tidePhase: 0 }) - 1.36) < 1e-12);
  // 退潮（ep 0.7，减益）：向 1 收敛 m → 1 - (1-m)/boost
  const ebb = { ...base, tidePhase: 2, resonance: { ...base.resonance, focus: 'pt' } };
  assert.ok(Math.abs(tideMultForPhase('ep', 2, ebb) - (1 - 0.3 / 1.2)) < 1e-12);
  // 乱流：坏事件权重 2（越低越好，减益）被削弱
  const chaos = { ...base, tidePhase: 3, resonance: { ...base.resonance, focus: 'dm' } };
  assert.ok(Math.abs(tideMultForPhase('eventBad', 3, chaos) - (1 + 1 / 1.2)) < 1e-12);
  const main = read('main.js');
  assert.ok(main.includes('data-tip="效果 +${effectPct}%，减益效果减少，增益增加"'));
  assert.ok(main.includes('减益效果减少，增益增加'));
});

test('v550-3 AI 基础：一潮汐（150 秒）触发一次，四相=一游戏天 4 次', () => {
  assert.equal(BALANCE.ai.interval, 150);
  assert.equal(BALANCE.ai.interval, BALANCE.tide.phaseDuration);
  const interval = BALANCE.tide.phaseDuration * 4;
  assert.equal(interval, 600, '一天 4 次，且一天 600 游戏秒');
});

test('v550-4 AI 基础动作占编：升级/招募不设上限，自动领取上限 1 名助手', () => {
  for (const id of ['upgrade', 'hire']) {
    assert.equal(REG.crewMaxOf(id), Infinity, `${id} 不再有 crewMax=1 上限`);
  }
  assert.equal(REG.crewMaxOf('claim'), 1, '自动领取上限 1 名助手');
  const registry = read('core/aiActionRegistry.js');
  assert.match(registry, /id: 'claim', switchKey: 'autoClaim'[\s\S]{0,120}crewMax: 1/, '注册表声明自动领取占编上限');
  const wiki = read('data/wiki.js');
  assert.ok(wiki.includes('自动领取最多绑定 1 名助手'));
  assert.ok(wiki.includes('每多绑定 1 名助手，一潮汐（150 秒）内就多触发 1 次'));
});
