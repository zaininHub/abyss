// v5.4.x 第 18 轮反馈回归：
//   学者契约加难；镜像晋升任务按实际契约判定；共鸣悬浮文案简化且数值回调；
//   相对论成本上调、3/6 掌握日志、6/6 手动跃迁；机会感知器削弱并解释事件；
//   异形置顶且改为固定加成；AI 动作保持统一两列顺序。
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
const { BALANCE } = await import('../src/data/balance.js');
const { MIRROR_CONTRACTS } = await import('../src/data/mirror.js');
const { chapterTasks } = await import('../src/data/tasks.js');
const R = await import('../src/data/relativity.js');
const { SHAPES, shapeBonusPct } = await import('../src/data/shapes.js');
const res = await import('../src/core/resonance.js');

test('v549-1 学者契约要求 6 项研究，晋升任务按玩家实际签约判定', () => {
  const scholar = MIRROR_CONTRACTS.find(c => c.id === 'scholar');
  assert.ok(scholar.desc.includes('6 项'));
  assert.equal(scholar.test({ rpTheories: { a: 1, b: 1, c: 1, d: 1, e: 1 } }), false, '少一项不算达成');
  assert.equal(scholar.test({ rpTheories: { a: 1, b: 1, c: 1, d: 1, e: 1, f: 1 } }), true);

  const task = chapterTasks(7).find(t => t.name === '条款达成');
  assert.ok(task, '第七章仍有条款达成职守');
  assert.ok(!task.desc.includes('翻一倍') && !task.desc.includes('2 倍'));
  S.mirrorRun = { contract: 'scholar', base: 1 };
  S.rpTheories = { a: 1, b: 1, c: 1, d: 1, e: 1 };
  assert.equal(task.progress(S), 0);
  S.rpTheories = { a: 1, b: 1, c: 1, d: 1, e: 1, f: 1 };
  assert.equal(task.progress(S), 1, '学者契约按 6 项研究完成');
  S.mirrorRun = { contract: 'conqueror', base: 100 };
  S.runEarned = 199;
  assert.equal(task.progress(S), 0);
  S.runEarned = 200;
  assert.equal(task.progress(S), 1, '征服者契约按产出翻倍完成');
  S.mirrorRun = {};
  assert.equal(task.progress(S), 0, '未签约不推进');
});

test('v549-2 相对论学习成本大幅上升，控制台记录 3/6 与 6/6 解锁日志', () => {
  assert.deepEqual(R.RELATIVITY_PAPERS.map(p => p.cost), [100, 200, 400, 800, 1600, 3200]);
  const papers = n => ({ starchart: { papers: Object.fromEntries(R.RELATIVITY_PAPERS.slice(0, n).map(p => [p.id, 1])) } });
  assert.equal(R.relativityComplete(papers(5)), false);
  assert.equal(R.relativityComplete(papers(6)), true, '6/6 后开放手动跃迁');
  const src = read('src/modules/expedition.js');
  assert.ok(src.includes("log('⚡ 已掌握跃迁：跃迁涌动已开放'"), '3/6 掌握跃迁打日志');
  assert.ok(src.includes("log('🌌 相对论全部完成：手动跃迁已开放'"), '6/6 完成打日志');
  assert.ok(src.includes("log(`⚡ 手动跃迁：${g.name} 剩余时间压缩至"), '手动跃迁也打日志');
  assert.ok(src.includes('const showWarp = starResSeen() && relRelativityComplete(S);'), '手动跃迁按钮要 6/6 后才出现');
});

test('v549-3 相位共鸣只说明层数越高效果越强，且最大加成回调到 20% / 10%', () => {
  const main = read('src/main.js');
  assert.ok(main.includes('data-tip="效果 +${effectPct}%，减益效果减少，增益增加"'));
  assert.ok(!main.includes('换相位层数减半 · 层数越高'), '不再在层数气泡里堆规则');
  const fixed = { chapter: '10', projectsDone: 50, prestige: 0, tidePhase: 0,
    resonance: { enabled: true, layers: 20, focus: 'ep', phase: 0, acc: 0 } };
  assert.ok(Math.abs(res.resonanceEffectMult(fixed) - 1.20) < 1e-9);
  assert.ok(Math.abs(res.resonanceEffectMult({ ...fixed, resonance: { ...fixed.resonance, focus: 'tide' } }) - 1.10) < 1e-9);
});

test('v549-4 机会感知器效果减半，卡面不再附带括号说明', () => {
  const sensor = BALANCE.buildingsV21.find(b => b.id === 'chance_sensor');
  assert.ok(sensor, '机会感知器仍在');
  assert.equal(sensor.fx.key, 'eventFreqAdd');
  assert.equal(sensor.fx.value, 0.15);
  assert.equal(sensor.desc, '每级随机事件触发频率 +15%', '删除括号内容');
  assert.ok(!sensor.desc.includes('（') && !sensor.desc.includes('('), '无括号说明');
  const sharp = BALANCE.buildingsV21.find(b => b.id === 'chance_sensor_2');
  assert.equal(sharp.desc, '每级随机事件奖励 +50%', '锐版同样去掉括号说明');
});

test('v549-5 异形类目置底：已显形并入异兽列表，移除剧情式文案', () => {
  const html = read('index.html');
  assert.ok(html.indexOf('id="pet-grid"') < html.indexOf('id="shape-grid"'), '未显形异形类目在异兽列表下方');
  const data = read('src/data/shapes.js');
  assert.ok(!data.includes('shapeLevelOf'), '不再跟随最高异兽等级');
  assert.ok(SHAPES.every(s => s.bonus.value > 0 && s.bonus.perLv === undefined));
  assert.ok(SHAPES.every(s => s.story === undefined), '删除异形剧情式文案');
  assert.equal(shapeBonusPct(SHAPES[0]), 2.5);
  const mod = read('src/modules/shapes.js');
  assert.ok(!mod.includes('自动显形中') && !mod.includes('每级') && !mod.includes('Lv '), '卡面不再展示成长规则');
  assert.ok(mod.includes('${def.bonus.label} +${pctText}%'), '只显示最终加成数值');
  assert.ok(mod.includes('class="pet-card') && mod.includes('data-shape-hunger='), '异形卡复用异兽标准 UI');
  assert.ok(mod.includes('data-shape-locked='), '未显形类目由底部容器展示');
  const pets = read('src/modules/pets.js');
  assert.ok(pets.includes('shapeCardHtml') && pets.includes('html += shapeCards'), '已显形异形并入异兽网格展示');
});

test('v549-6 AI 动作保持统一两列网格，按注册表顺序从左到右从上到下排', () => {
  const ai = read('src/modules/ai.js');
  assert.ok(ai.includes("const actionCards = `${basics}${buildHtml}${techHtml}`;"), '购建排在研究前，与注册表顺序一致');
  assert.equal((ai.match(/class="ai-action-grid"/g) || []).length, 1);
  const css = read('src/style.css');
  assert.match(css, /\.ai-action-grid \{ display: grid; grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/);
  assert.ok(!css.includes('.ai-action-grid > .ai-action:last-child:nth-child(odd)'), '不让自动买内存独占整行');
});
