// v5.4.5 第 13 轮反馈验收：
// ① 忠诚/团结/对抗说明与数值收进宗室顶部；
// ② FP/虔诚/超验收进宗教总览顶部，内部不再重复；
// ③ 职级效果逐行展示并加大行距；
// ④ AI 助手保持两列、顶栏资源值贴近标签；
// ⑤ 赞颂任务文案不再提“攒到八成”；
// ⑥ 相对论 3/6 即掌握跃迁。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RELATIVITY_PAPERS, RELATIVITY_WARP_REQUIRED } from '../src/data/relativity.js';

const rel = readFileSync(new URL('../src/modules/religions.js', import.meta.url), 'utf8');
const prestige = readFileSync(new URL('../src/modules/prestige.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
const tasks = readFileSync(new URL('../src/data/tasks.js', import.meta.url), 'utf8');
const expedition = readFileSync(new URL('../src/modules/expedition.js', import.meta.url), 'utf8');
const wiki = readFileSync(new URL('../src/data/wiki.js', import.meta.url), 'utf8');

test('v545-1 忠诚/团结/对抗说明与数值集中在宗室顶部', () => {
  const duty = rel.slice(rel.indexOf('function dutyHtml('), rel.indexOf('// v4.4.0 P3+P4（§8）：总览页的 FP 经济区'));
  assert.ok(duty.includes('religion-duty-summary'), '宗室顶部摘要容器存在');
  assert.ok(duty.includes('data-org-loyal='), '忠诚值渲染在顶部摘要');
  assert.ok(duty.includes('data-org-chips='), '对抗值渲染在顶部摘要');
  assert.ok(!duty.includes('名朝圣者'), '删除“共 x 名朝圣者”');
  assert.ok(!duty.includes('mechanicalHelp'), '说明不再重复挂在每个组织块下');
  assert.ok(duty.indexOf('${summaryHtml}') < duty.indexOf('${blocks}'), '顶部摘要排在组织块之前');
  assert.ok(duty.includes('<div style="font-size:12px;color:var(--text-2)">编制 <b>${n}/${slots}</b> · 堂口 Lv.${oRec2.lv}</div>'), '组织块只保留编制与堂口，不再重复忠诚/团结/对抗');
});

test('v545-2 FP/虔诚/超验只在总览顶部汇总', () => {
  assert.ok(rel.includes('religion-overview-res'), '顶部资源条存在');
  assert.ok(rel.includes('<span>🙏 FP <b>'), 'FP 当前值在顶部');
  assert.ok(rel.includes('<span>虔诚 <b style="color:var(--purple)">'), '虔诚在顶部');
  assert.ok(rel.includes('<span>超验 <b style="color:var(--purple)">Lv.'), '超验等级在顶部');
  assert.ok(!rel.includes('升级链：圣所产出 FP'), '删除升级链长文案');
  assert.ok(!rel.includes('<span>虔诚（永久）</span>'), '内部不再重复虔诚面板值');
  assert.ok(!rel.includes('<span>超验层级</span>'), '内部不再重复超验层级');
  assert.ok(rel.includes('超验（-${fmt(transcendCost())} 虔诚 · 赞颂转化率 ×'), '超验括号内显示成本与转化率效果');
  assert.ok(rel.includes('赞颂：把全部 FP 转为虔诚'), '赞颂行不再重复内部数值');
});

test('v545-3 职级效果逐行展示且行距放大', () => {
  assert.ok(prestige.includes('prg-rank-title'), '职级标题使用独立样式');
  assert.ok(prestige.includes('prg-rank-effects'), '职级效果容器存在');
  assert.equal((prestige.match(/prg-rank-effect"/g) || []).length, 3, '三项职级效果逐行展示');
  const effectRule = css.match(/\.prg-rank-effect\s*\{[^}]*\}/)?.[0] || '';
  assert.match(effectRule, /line-height:\s*2\b/, '职级效果行距为 2');
  const titleRule = css.match(/\.prg-rank-title\s*\{[^}]*\}/)?.[0] || '';
  assert.match(titleRule, /line-height:\s*1\.9\b/, '职级标题行距 1.9');
});

test('v545-4 AI 助手保持两列、顶栏资源值不远离标签', () => {
  const grid = css.match(/\.ai-action-grid\s*\{[^}]*\}/)?.[0] || '';
  assert.match(grid, /repeat\(2, minmax\(0, 1fr\)\)/, 'AI 助手仍为两列');
  assert.ok(!/\.ai-action-grid > \.ai-action:last-child:nth-child\(odd\)/.test(css),
    '不再把奇数行动作末卡拉满整行');
  const stat = css.match(/\.topbar > \.stat > span:not\(\.drain-warn\)\s*\{[^}]*\}/)?.[0] || '';
  assert.match(stat, /text-align:\s*left/, '顶栏数值左对齐，贴近标签');
});

test('v545-5 赞颂任务不再要求攒到八成', () => {
  assert.ok(!tasks.includes('把信仰攒到八成'), '删除八成文案');
  assert.ok(tasks.includes('完成一次赞颂，把 FP 转为虔诚。'), '保留中性的赞颂任务说明');
});

test('v545-6 相对论 3/6 解锁跃迁，后三篇继续加成', () => {
  assert.equal(RELATIVITY_WARP_REQUIRED, 3);
  assert.equal(RELATIVITY_PAPERS[2].mastery, true, '第三篇即标记掌握');
  assert.ok(!RELATIVITY_PAPERS[5].mastery, '第六篇不再标记掌握');
  assert.ok(RELATIVITY_PAPERS[5].desc.includes('航行时间 -10%'), '第六篇仍保留跃迁相关加成');
  assert.ok(expedition.includes('if (!wasMastered && relWarpMastered(S)) {'), '只在首次掌握时弹出掌握提示');
  assert.ok(expedition.includes("log('⚡ 已掌握跃迁：跃迁涌动已开放'"), '首次出现跃迁时写日志');
  assert.ok(wiki.includes('研读到 <b>3/6</b>') || wiki.includes('研读到 <b>3/6</b>（完成《论动体的电动力学》）'), '百科同步 3/6 说明');
});
