// v5.7（用户 12-18 第 32 轮反馈）：P房直接限制赛车购满即隐藏购买入口；宗教整块重绘后同步灰显。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = rel => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

test('v566-1 P房满 5 台后不再渲染购车按钮', () => {
  const panel = read('src/modules/racingPanel.js');
  assert.match(panel, /full\s*\n?\s*\? `?\<span class="count mono"\>已满 \$\{RACE\.carCap\}\/\$\{RACE\.carCap\}/, '满 5 台显示已满而非购车按钮');
  assert.match(panel, /: `\<button class="btn tiny\$\{cant \? ' cant' : ''\}" data-race-buy=/, '未满时仍由 P房购买按钮购车');
});

test('v566-2 宗教切换大模块整块重绘后同步应用灰显', () => {
  const rel = read('src/modules/religions.js');
  const start = rel.indexOf('export function renderReligionPanel(');
  const end = rel.indexOf('const RELIGION_LINE_SUBTABS');
  const fn = rel.slice(start, end);
  assert.equal((fn.match(/refreshReligionAffordability\(\);/g) || []).length, 2, '解锁与未解锁分支都在 innerHTML 后同步刷新');
});
