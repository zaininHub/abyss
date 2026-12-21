// v5.2.25：宗教线页签内部内容过多——按游戏内容再分二级页签（建筑 / 宗室 / 编年史），同一时刻只展开一栏。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/modules/religions.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');

test('v5225-1 三条战线共用二级页签：建筑 / 宗室 / 编年史', () => {
  const block = src.slice(src.indexOf('const RELIGION_LINE_SUBTABS'), src.indexOf('function lineTabsHtml'));
  assert.match(block, /\{ id: 'build', name: '建筑' \}/);
  assert.match(block, /\{ id: 'duty', name: '宗室' \}/);
  assert.match(block, /\{ id: 'chron', name: '编年史' \}/);
  assert.match(src, /return head \+ `<div class="religion-line-tab">\$\{lineSubHtml\(cur\)\}<\/div>`/,
    '线页签内容统一走 lineSubHtml（中土/欧陆/西部一致）');
});

test('v5225-2 只渲染当前栏，空栏不露出页签入口', () => {
  const block = src.slice(src.indexOf('function lineSubHtml'), src.indexOf('function lineTabsHtml'));
  assert.match(block, /build: buildingsHtml\(lineId\)/);
  assert.match(block, /duty: dutyHtml\(lineId\)/);
  assert.match(block, /chron: chronicleHtml\(lineId\)/);
  assert.match(block, /const tabs = RELIGION_LINE_SUBTABS\.filter\(t => panes\[t\.id\]\)/,
    '没有内容的栏（如未分宗前的宗室）不出现入口');
  assert.match(block, /if \(!tabs\.some\(t => t\.id === religionLineSub\)\) religionLineSub = tabs\[0\]\.id/,
    '当前栏不可用时回退到首个可用栏');
  assert.match(block, /return `\$\{head\}<div class="religion-subpane">\$\{panes\[religionLineSub\]\}<\/div>`/,
    '同一时刻只渲染当前二级页签的内容');
});

test('v5225-3 点击二级页签切换并记忆当前栏', () => {
  assert.match(src, /const subEl = e\.target\.closest\('\[data-religion-subtab\]'\)/);
  assert.match(src, /religionLineSub = subEl\.getAttribute\('data-religion-subtab'\)/);
  assert.match(src, /religionLineSub = subEl\.getAttribute\('data-religion-subtab'\);\s*renderReligionPanel\(container\);/);
});

test('v5225-4 二级页签样式与建筑栏首标题紧排', () => {
  assert.match(css, /\.religion-subtabs\s*\{[^}]*display:\s*flex[^}]*gap:\s*6px/);
  assert.match(css, /\.religion-subtabs \+ \.religion-subpane > \.religion-sec-head:first-child\s*\{[^}]*margin-top:\s*2px/);
});
