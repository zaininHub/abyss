// 5.1.0-alpha 五补反馈：①顶栏天数满一年改「X年X天」；②律令演绎只放大政策增量（基线恒 1）。
// ①为展示层；②为读侧乘区修正（无政策时不再凭空加成），均不改政策/研究数值配置。
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const root = new URL('../', import.meta.url);
const read = p => readFileSync(new URL(p, root), 'utf8');
const stripJs = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

const time = await import('../src/core/time.js');
const { fmtGameDaySpan, DAYS_PER_GAME_YEAR } = time;
const { S } = await import('../src/state.js');
const { policyMult } = await import('../src/data/policies.js');
const { researchMult } = await import('../src/core/research.js');

test('v514-U1 游戏年常量与天数格式化', () => {
  assert.equal(DAYS_PER_GAME_YEAR, 365, '1 游戏年应为 365 游戏天（拍板 17）');
  assert.equal(fmtGameDaySpan(0), '0天');
  assert.equal(fmtGameDaySpan(1), '1天');
  assert.equal(fmtGameDaySpan(364), '364天');
  assert.equal(fmtGameDaySpan(365), '1年', '满整年省略 0 天');
  assert.equal(fmtGameDaySpan(366), '1年1天');
  assert.equal(fmtGameDaySpan(400), '1年35天');
  assert.equal(fmtGameDaySpan(730), '2年');
  assert.equal(fmtGameDaySpan(1095 + 7), '3年7天');
  assert.equal(fmtGameDaySpan(-5), '0天', '非法天数回落 0');
});

test('v514-U2 顶栏 renderTide 调用 fmtGameDaySpan', () => {
  const src = stripJs(read('src/main.js'));
  assert.match(src, /import \{[^}]*fmtGameDaySpan[^}]*\} from '\.\/core\/time\.js'/, 'main.js 应导入 fmtGameDaySpan');
  assert.match(src, /class="tide-day mono">\$\{fmtGameDaySpan\(day\)\}<\/span>/, '顶栏天数应走 fmtGameDaySpan');
});

test('v514-U3 律令演绎只放大政策增量，基线恒 1', () => {
  const saved = { policies: S.policies, rp: S.rpTheories, vow: S.vowPolicyBoost };
  S.policies = {}; S.rpTheories = {}; S.vowPolicyBoost = false;
  try {
    assert.equal(policyMult('ep'), 1);
    S.rpTheories = { rp_policy: 8 };
    assert.equal(policyMult('ep'), 1, '无政策时律令演绎不得凭空给产出加成（旧 (1+sum)×mult 的 bug）');
    S.policies = { route: 'order_route' };
    const want = 1 + 0.20 * researchMult('policy');
    assert.ok(Math.abs(policyMult('ep') - want) < 1e-9, `应=${want}，实际 ${policyMult('ep')}`);
    S.vowPolicyBoost = true; // v5.2.11：立誓玩法下线，vowPolicyBoost 不再参与政策乘区
    assert.ok(Math.abs(policyMult('ep') - want) < 1e-9, '立誓 +5% 已随玩法下线移除');
  } finally {
    S.policies = saved.policies; S.rpTheories = saved.rp; S.vowPolicyBoost = saved.vow;
  }
});
