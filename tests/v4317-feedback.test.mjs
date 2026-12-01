// v4.3.17 反馈：班组岗位下拉框过宽，出现晋升领导时会产生不必要的扩大
// 根因：.crew-line-act select[data-bind] { flex: 1 1 auto; max-width: 110px } ——
//   无晋升按钮时被挤压 ~78px，晋升领导后其他卡按钮消失、下拉弹到 110px 顶满 → 两态跳变 + 过宽。
// 修复：固定 width: 78px + flex: 0 0 auto（78 + gap6 + 晋升按钮 50.9 ≈ 卡内可用 135.6；
//   取 88 会把按钮压到 41.6 触发「晋升★」换行、按钮撑高 32px 连锁卡高 +13，v4314 回归实测）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const css = readFileSync(join(ROOT, 'src/style.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '') // 剥块注释
  .replace(/\/\/[^\n]*/g, '');      // 剥行注释

test('R1 岗位下拉固定窄宽（width:78px，非弹性伸缩）+ 按钮 nowrap', () => {
  const m = css.match(/\.crew-line-act select\[data-bind]\s*\{([^}]+)\}/);
  assert.ok(m, '缺少 .crew-line-act select[data-bind] 规则');
  assert.ok(/width:\s*78px/.test(m[1]), `应为固定 width:78px（实际「${m[1].trim()}」）`);
  assert.ok(/flex:\s*0\s*0\s*auto/.test(m[1]), '应为 flex:0 0 auto（不参与伸缩）');
  assert.ok(!/flex:\s*1\s*1\s*auto/.test(m[1]), '不应保留 flex:1 1 auto（两态跳变根因）');
  assert.ok(!/max-width/.test(m[1]), '不应再用 max-width 弹性上限');
  const b = css.match(/\.crew-line-act \.btn\s*\{([^}]+)\}/);
  assert.ok(b && /white-space:\s*nowrap/.test(b[1]), '晋升按钮应 white-space:nowrap（防★换行撑高卡片）');
});

// v4.6.22 反馈②（用户截图）：领导卡「领导席占位+卸任★」与其他线程「岗位下拉」不在一条线——
//   占位 17px / 下拉 16px / 按钮 22px 各自居中后顶点错开 1~3px。统一行高与三控件高度 24px，
//   并禁止 crew.js 再输出内联几何样式（内联会绕过样式表的统一管理）。
test('R2 操作行与三控件统一 24px（领导席占位/岗位下拉/晋升按钮同线）', () => {
  const row = css.match(/\.crew-line-act\s*\{([^}]+)\}/);
  assert.ok(row && /height:\s*24px/.test(row[1]), `操作行应为固定 height:24px（实际「${row && row[1].trim()}」）`);
  const sel = css.match(/\.crew-line-act select\[data-bind]\s*\{([^}]+)\}/);
  assert.ok(sel && /height:\s*24px/.test(sel[1]), '岗位下拉应 height:24px');
  const ph = css.match(/\.crew-bind-placeholder\s*\{([^}]+)\}/);
  assert.ok(ph && /height:\s*24px/.test(ph[1]), '领导席占位应 height:24px');
  const btn = css.match(/\.crew-line-act \.btn\s*\{([^}]+)\}/);
  assert.ok(btn && /height:\s*24px/.test(btn[1]), '晋升/卸任按钮应 height:24px');
});

test('R3 crew.js 不再输出内联几何样式（宽度/字号/内边距交给样式表统一管理）', () => {
  const js = readFileSync(join(ROOT, 'src/modules/crew.js'), 'utf8');
  const sel = js.match(/<select data-bind[^(]*?\$\{bindOpts\}<\/select>/);
  assert.ok(sel, '岗位下拉模板存在');
  assert.ok(!/style="/.test(sel[0]), `下拉不应带内联 style（实际「${sel[0].slice(0, 80)}」）`);
  const btn = js.match(/<button class="btn" data-leader[^>]*>/);
  assert.ok(btn && !/style="/.test(btn[0]), `晋升/卸任按钮不应带内联 style（实际「${btn && btn[0]}」）`);
});
