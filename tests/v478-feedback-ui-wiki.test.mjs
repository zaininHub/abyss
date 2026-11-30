// v4.6.22 反馈五项：星辰精炼 +0 / 深空探测章节 / 已选政策可见性 / 自动研究可达 / wiki 排版
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const read = p => readFileSync(join(SRC, p), 'utf8');

test('① 星辰精炼：增量 <0.01 时回落百分比，并给出当前绝对值（不再出现 +0）', () => {
  const shop = read('modules/shop.js');
  assert.ok(/Math\.abs\(diff\) >= 0\.01/.test(shop), 'DM 等小基数轴必须设 0.01 阈值');
  assert.ok(/cur\.toFixed\(2\)/.test(shop), '小值要两位小数，避免 0.05 被 fmt 成 0.1');
  assert.ok(/下一级 \$\{pct\}/.test(shop), '保留百分比兜底');
});

test('② 深空探测与星图同章（第 4 章），不得早于门', () => {
  const techs = read('data/techs.js');
  // 用 import 读值：正则会被同一行前面的注释示例干扰
  const line = techs.split('\n').find(l => l.includes("id:'deep_space'"));
  assert.ok(line, 'deep_space 定义缺失');
  const m = line.match(/minChapter:(\d+)/);
  assert.ok(m, 'deep_space 缺 minChapter');
  assert.equal(m[1], '4');
  // 星图门是第 4 章：钥匙不得比门早
  const gates = read('core/chapterGates.js');
  const sm = gates.match(/starchart:\s*(\d+)/);
  assert.ok(sm);
  assert.ok(Number(m[1]) >= Number(sm[1]), 'deep_space 章节门不得早于星图门');
});

test('③ 已选政策：摘要条 + 锁定角标 + 已选卡高亮（三层提示）', () => {
  const pol = read('modules/policies.js');
  assert.ok(pol.includes('policy-summary'), '缺顶部摘要条');
  assert.ok(pol.includes('policy-locked-tag'), '缺「已锁定」角标');
  assert.ok(pol.includes('data-policy-jump'), 'chip 应可跳转到对应组');
  const css = read('style.css');
  assert.ok(/\.item\.policy-on\s*\{[^}]*border-left:\s*3px/.test(css), '已选卡要有左侧色条');
  assert.ok(css.includes('.policy-chips'));
});

test('④ 自动研究在默认线可达：techs 自带 auto_tech，故事线不再重复 append', () => {
  const techs = read('data/techs.js');
  assert.ok(/id:'auto_tech'[^;]*req:\['ai_core'\]/.test(techs), '默认表应有 auto_tech 且前置 ai_core');
  assert.ok(/id:'auto_tech'[^;]*minChapter:5/.test(techs), '第 5 章开放（与进阶自动化节奏一致）');
  const line = read('storylines/line_order.js');
  assert.ok(!/append:\s*\[[^\]]*id: 'auto_tech'/.test(line), 'line_order 不应重复 append auto_tech');
});

test('⑤ wiki：同一条目不在一行里重复出现；长内容用折叠块与次标题', () => {
  const wiki = read('data/wiki.js');
  assert.ok(wiki.includes('wikiFold'), '缺折叠块 helper');
  const body = read('data/wiki.js');
  // 解锁总表里「深潜」行：说明列不得再重复「深潜」
  assert.ok(!/<tr><td>深潜<\/td><td>[^<]*<\/td><td>深潜/.test(body), '深潜行说明重复了条目名');
  // 资源总览 VS 行：解锁列不得与来源/用途三连重复
  assert.ok(!/<tr><td>🌑 VS 虚空碎片<\/td><td>深潜解锁<\/td><td>深潜/.test(body), 'VS 行重复了「深潜」');
  // 章节推进条件表要跟上 v4.6 的新条件
  assert.ok(wiki.includes("4: '晋升满 6 次'"), '第 4 章条件已改为 prestige>=6');
  assert.ok(wiki.includes('签下镜像契约'), '第 8 章条件已改为动作门槛');
  assert.ok(wiki.includes('跑过一次深潜'), '第 12 章条件已改为动作门槛');
});
