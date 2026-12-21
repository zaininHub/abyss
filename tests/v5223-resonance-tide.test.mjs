// v5.4.7 反馈：相位共鸣不再操控潮汐时长，而是随层数增强当前相位效果
//   ① 五选项互斥：随潮汐共鸣（焦点随潮汐相位轮换）+ 四个固定相位焦点；选中即开启，再次点击关闭。
//   ② 固定焦点只在对应相位叠层并增强 1%/层；随潮汐共鸣任意相位叠层但只增强 0.5%/层。
//   ③ 面板文案与百科同步说明；潮汐计时不再受共鸣影响，资源倍率只由效能编排提供。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = p => readFileSync(join(ROOT, p), 'utf8');
const MAIN = read('src/main.js');
const WIKI = read('src/data/wiki.js');
const ORCH = read('src/core/orchestration.js');

const res = await import('../src/core/resonance.js');

const unlocked = (extra = {}) => ({
  chapter: '10', projectsDone: 50, prestige: 0, tidePhase: 0,
  resonance: { enabled: true, layers: 10, focus: 'tide', phase: 0, acc: 0 },
  ...extra,
});

test('T1 随潮汐共鸣：焦点按潮汐相位轮换，层数增强全相位效果', () => {
  const S = unlocked();
  const order = ['ep', 'rp', 'pt', 'dm']; // 涨潮 / 平潮 / 退潮 / 乱流
  for (let phase = 0; phase < 4; phase++) {
    S.tidePhase = phase;
    const sm = res.resonanceSummary(S);
    assert.equal(sm.focus, 'tide', '原始选择保留 tide');
    assert.equal(sm.tideFollow, true, '随潮汐共鸣标记为 true');
    assert.equal(sm.effectiveFocus, order[phase], `相位 ${phase} 焦点应为 ${order[phase]}`);
    assert.equal(sm.currentFocus, order[phase], '当前相位对应焦点');
    assert.equal(sm.phaseMatches, true, '随潮汐共鸣恒命中相位');
    assert.ok(Math.abs(sm.effectMult - 1.05) < 1e-9, '10 层随潮汐共鸣 ×1.05');
    assert.ok(Math.abs(res.resonanceEffectMult(S) - 1.05) < 1e-9, '读侧同源');
    const focused = sm.rows.filter(r => r.focused);
    assert.equal(focused.length, 1, '仅一个相位被标为焦点');
    assert.equal(focused[0].key, order[phase], '摘要高亮行与相位焦点一致');
    const current = sm.rows.filter(r => r.current);
    assert.equal(current.length, 1);
    assert.equal(current[0].key, order[phase]);
  }
});

test('T2 关闭 / 未解锁：不叠层不增强，资源倍率恒不受影响', () => {
  const off = unlocked();
  off.resonance.enabled = false;
  assert.equal(res.resonanceEffectMult(off), 1);
  assert.equal(res.resonanceTideRate(off), 1, '旧计时钩子恒为 1');
  const locked = unlocked({ chapter: '1', projectsDone: 0, prestige: 0 });
  assert.equal(res.resonanceEffectMult(locked), 1);
  for (const k of ['ep', 'rp', 'pt', 'dm']) assert.equal(res.resonanceMult(k, off), 1);
  assert.doesNotMatch(ORCH, /resonanceMult/);
});

test('T3 固定焦点：只在对应相位叠层、增强 1%/层，随潮汐共鸣任意相位叠层增强 0.5%/层', () => {
  const S = unlocked({ tidePhase: 0, resonance: { enabled: true, layers: 10, focus: 'ep', phase: 0, acc: 0 } });
  assert.ok(Math.abs(res.resonanceEffectMult(S) - 1.1) < 1e-9, '固定焦点 10 层 ×1.10');
  S.tidePhase = 1;
  assert.equal(res.resonanceEffectMult(S), 1, '相位不匹配不增强');
  const switched = res.tickResonance(S, 0);
  assert.equal(switched.layers, 5, '换相位层数减半');
  res.tickResonance(S, 12);
  assert.equal(S.resonance.layers, 5, '相位不匹配不叠层');

  const F = unlocked({ tidePhase: 1, resonance: { enabled: true, layers: 0, focus: 'rp', phase: 1, acc: 0 } });
  res.tickResonance(F, 12);
  assert.equal(F.resonance.layers, 1, '固定焦点在对应相位叠层');
  F.resonance.layers = 20;
  assert.ok(Math.abs(res.resonanceEffectMult(F) - 1.2) < 1e-9, '20 层固定焦点 ×1.20');

  const T = unlocked({ tidePhase: 2, resonance: { enabled: true, layers: 0, focus: 'tide', phase: 2, acc: 0 } });
  res.tickResonance(T, 12);
  assert.equal(T.resonance.layers, 1, '随潮汐共鸣任意相位叠层');
  T.resonance.layers = 20;
  assert.ok(Math.abs(res.resonanceEffectMult(T) - 1.1) < 1e-9, '20 层随潮汐共鸣 ×1.10');
});

test('T4 五选项互斥：选中即开启、跨项切换、再点当前项关闭；换相位层数减半', () => {
  const S = unlocked({ tidePhase: 2, resonance: { enabled: true, layers: 3, focus: 'ep', phase: 2, acc: 0 } });
  assert.equal(res.chooseResonanceOption(S, 'tide'), true);
  assert.equal(S.resonance.enabled, true);
  assert.equal(S.resonance.focus, 'tide');
  assert.equal(S.resonance.layers, 3);
  assert.equal(res.chooseResonanceOption(S, 'dm'), true);
  assert.equal(S.resonance.enabled, true);
  assert.equal(S.resonance.focus, 'dm');
  assert.equal(res.resonanceSummary(S).tideFollow, false);
  assert.equal(res.resonanceEffectMult(S), 1, 'dm 焦点而当前退潮不增强');
  S.tidePhase = 3;
  assert.ok(Math.abs(res.resonanceEffectMult(S) - 1.03) < 1e-9, '乱流相位生效');
  assert.equal(res.chooseResonanceOption(S, 'dm'), true);
  assert.equal(S.resonance.enabled, false);
  assert.equal(res.chooseResonanceOption(S, 'tide'), true);
  assert.equal(S.resonance.enabled, true);
  assert.equal(S.resonance.focus, 'tide');
  const snap = JSON.stringify(S.resonance);
  assert.equal(res.chooseResonanceOption(S, 'bogus'), false);
  assert.equal(JSON.stringify(S.resonance), snap);
  const locked = { chapter: '1', projectsDone: 0, prestige: 0, resonance: {} };
  assert.equal(res.chooseResonanceOption(locked, 'tide'), false);
  assert.equal(locked.resonance.enabled, undefined);
  assert.equal(res.resonanceState({ resonance: { focus: 'weird' } }).focus, 'ep');

  // 换相位层数减半
  const P = unlocked({ tidePhase: 0, resonance: { enabled: true, layers: 8, focus: 'ep', phase: 0, acc: 0 } });
  P.tidePhase = 1;
  const r = res.tickResonance(P, 0);
  assert.equal(r.phaseChanged, true);
  assert.equal(P.resonance.layers, 4);
});

test('T5 面板五选一文案与收纳接线；百科同步说明', () => {
  assert.match(MAIN, /data-res-tide="1"[^>]*aria-label="随潮汐共鸣"/, '首项为随潮汐共鸣按钮');
  assert.ok(MAIN.includes('>随潮汐共鸣</button>'), '按钮可见文案「随潮汐共鸣」');
  assert.ok(!MAIN.includes('aria-label="切换相位共鸣开关"'), '旧开关文案已删');
  assert.match(MAIN, /固定焦点：\$\{f\.name\}/, '焦点按钮 title 写明「固定焦点」');
  assert.ok(MAIN.includes("chooseResonanceOption(S, 'tide')"), '首项点击走互斥入口');
  assert.ok(MAIN.includes('chooseResonanceOption(S, btn.dataset.resFocus)'), '焦点点击走互斥入口');
  assert.ok(MAIN.includes('res.enabled && res.focus === f.id'), '焦点高亮要求已开启且选中（五选一）');
  assert.ok(MAIN.includes("res.enabled && res.focus === 'tide'"), '随潮汐高亮要求已开启且选中');
  assert.match(MAIN, /S\.tideTimer -= dt;/, '潮汐计时不再乘共鸣倍率');
  assert.ok(MAIN.includes('res.effectMult'), '面板显示当前相位效果增强');
  assert.ok(WIKI.includes('相位共鸣（强化当前相位效果）') && WIKI.includes('五个选项互斥'), '百科同步说明');
});
