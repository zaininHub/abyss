// v5.2.23（第 7 轮反馈）：相位共鸣第一个选项改为「随潮汐共鸣」并与四个固定焦点互斥
//   ① 五选项互斥：随潮汐共鸣（焦点随潮汐相位轮换：涨潮→产出 / 平潮→蒸馏 / 退潮→孵化 / 乱流→探采）
//      + 四个固定焦点；选中即开启，再次点击当前选中项关闭共鸣。
//   ② 数值读侧同源：resonanceMult / resonanceSummary 在随潮汐共鸣下按当前 tidePhase 解析焦点。
//   ③ 面板文案修正：首项不再是 ▲/△ 无文案开关，按钮文案「随潮汐共鸣」；旧 title/aria 已删。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = p => readFileSync(join(ROOT, p), 'utf8');
const MAIN = read('src/main.js');
const WIKI = read('src/data/wiki.js');

const res = await import('../src/core/resonance.js');

const unlocked = (extra = {}) => ({
  chapter: '10', projectsDone: 50, prestige: 0, tidePhase: 0,
  resonance: { enabled: true, layers: 10, focus: 'tide', phase: 0, acc: 0 },
  ...extra,
});

test('T1 随潮汐共鸣：焦点按潮汐相位轮换，增益/代价同口径', () => {
  const S = unlocked();
  const gain = 1 + 10 * res.RESONANCE_TUNING.focusGain;
  const side = 1 - 10 * res.RESONANCE_TUNING.sideCost;
  const order = ['ep', 'rp', 'pt', 'dm']; // 涨潮 / 平潮 / 退潮 / 乱流
  for (let phase = 0; phase < 4; phase++) {
    S.tidePhase = phase;
    const sm = res.resonanceSummary(S);
    assert.equal(sm.focus, 'tide', '原始选择保留 tide');
    assert.equal(sm.tideFollow, true, '随潮汐共鸣标记为 true');
    assert.equal(sm.effectiveFocus, order[phase], `相位 ${phase} 焦点应为 ${order[phase]}`);
    assert.ok(Math.abs(res.resonanceMult(order[phase], S) - gain) < 1e-9, `相位 ${phase} 焦点增益`);
    for (const k of order.filter(x => x !== order[phase])) {
      assert.ok(Math.abs(res.resonanceMult(k, S) - side) < 1e-9, `相位 ${phase} 非焦点 ${k} 代价`);
    }
    const focused = sm.rows.filter(r => r.focused);
    assert.equal(focused.length, 1, '仅一条管线被标为焦点');
    assert.equal(focused[0].key, order[phase], '摘要高亮行与相位焦点一致');
    for (const row of sm.rows) assert.equal(row.mult, res.resonanceMult(row.key, S), '摘要倍率走同一读侧');
  }
});

test('T2 关闭共鸣 / 未解锁：随潮汐共鸣不生效（恒 ×1）', () => {
  const off = unlocked();
  off.resonance.enabled = false;
  for (const k of ['ep', 'rp', 'pt', 'dm']) assert.equal(res.resonanceMult(k, off), 1);
  const locked = unlocked({ chapter: '1', projectsDone: 0, prestige: 0 });
  assert.equal(res.resonanceMult('ep', locked), 1);
});

test('T3 五选项互斥：选中即开启、跨项切换、再点当前项关闭', () => {
  const S = unlocked({ tidePhase: 2, resonance: { enabled: true, layers: 3, focus: 'ep', phase: 2, acc: 0 } });
  // 从固定焦点 切到 随潮汐共鸣：保持开启，焦点改成 tide，层数不丢
  assert.equal(res.chooseResonanceOption(S, 'tide'), true);
  assert.equal(S.resonance.enabled, true);
  assert.equal(S.resonance.focus, 'tide');
  assert.equal(S.resonance.layers, 3);
  assert.ok(Math.abs(res.resonanceMult('pt', S) - (1 + 3 * 0.015)) < 1e-9, '退潮相位焦点为孵化');
  // 从 随潮汐共鸣 切到固定焦点 dm：仍开启，退出随潮汐
  assert.equal(res.chooseResonanceOption(S, 'dm'), true);
  assert.equal(S.resonance.enabled, true);
  assert.equal(S.resonance.focus, 'dm');
  assert.equal(res.resonanceSummary(S).tideFollow, false);
  assert.ok(Math.abs(res.resonanceMult('dm', S) - (1 + 3 * 0.015)) < 1e-9);
  // 再点当前选中项：关闭共鸣
  assert.equal(res.chooseResonanceOption(S, 'dm'), true);
  assert.equal(S.resonance.enabled, false);
  assert.equal(res.resonanceMult('dm', S), 1);
  // 未开启时点任一选项：直接开启
  assert.equal(res.chooseResonanceOption(S, 'tide'), true);
  assert.equal(S.resonance.enabled, true);
  assert.equal(S.resonance.focus, 'tide');
  // 非法 / 未解锁不写状态
  const snap = JSON.stringify(S.resonance);
  assert.equal(res.chooseResonanceOption(S, 'bogus'), false);
  assert.equal(JSON.stringify(S.resonance), snap);
  const locked = { chapter: '1', projectsDone: 0, prestige: 0, resonance: {} };
  assert.equal(res.chooseResonanceOption(locked, 'tide'), false);
  assert.equal(locked.resonance.enabled, undefined);
  // 旧档无 tide / 非法 focus 仍回落安全值
  assert.equal(res.resonanceState({ resonance: { focus: 'weird' } }).focus, 'ep');
  assert.equal(res.resonanceState({}).focus, 'ep');
});

test('T4 面板五选一文案与互斥入口接线', () => {
  assert.match(MAIN, /data-res-tide="1"[^>]*aria-label="随潮汐共鸣"/, '首项为随潮汐共鸣按钮');
  assert.ok(MAIN.includes('>随潮汐共鸣</button>'), '按钮可见文案「随潮汐共鸣」');
  assert.ok(!MAIN.includes('aria-label="切换相位共鸣开关"'), '旧开关文案已删');
  assert.ok(!MAIN.includes('title="相位共鸣 ${res.layers}/${res.maxLayers} 层"'), '旧层数 title 已删');
  assert.match(MAIN, /固定焦点：\$\{f\.name\}/, '焦点按钮 title 写明「固定焦点」');
  assert.ok(MAIN.includes("chooseResonanceOption(S, 'tide')"), '首项点击走互斥入口');
  assert.ok(MAIN.includes('chooseResonanceOption(S, btn.dataset.resFocus)'), '焦点点击走互斥入口');
  assert.ok(MAIN.includes('res.enabled && res.focus === f.id'), '焦点高亮要求已开启且选中（五选一）');
  assert.ok(MAIN.includes("res.enabled && res.focus === 'tide'"), '随潮汐高亮要求已开启且选中');
  assert.ok(WIKI.includes('随潮汐共鸣') && WIKI.includes('五个选项互斥'), '百科同步说明');
});
