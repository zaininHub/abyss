// v4.6.28 顶栏资源悬浮：非 EP 资源只说自身流，职级不应有悬浮。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const main = readFileSync(join(ROOT, 'src/main.js'), 'utf8');
const tooltip = main.slice(main.indexOf('function resourceTipHtml'), main.indexOf('function escHtml'));
const bindings = main.slice(main.indexOf("for (const [id, kind] of [['h-rp-stat'"), main.indexOf("window.addEventListener('scroll'"));

test('顶栏职级没有资源悬浮绑定', () => {
  assert.doesNotMatch(bindings, /\['h-rank-stat',\s*'rank'\]/, '职级不是资源，不应绑定悬浮');
});

test('非 EP 资源悬浮不混入 EP 转换成本', () => {
  for (const kind of ['rp', 'pt', 'dm']) {
    const start = tooltip.indexOf(`kind === '${kind}'`);
    const end = tooltip.indexOf("} else if", start + 1);
    const block = tooltip.slice(start, end);
    assert.doesNotMatch(block, /consume\.push/, `${kind} 悬浮不应展示 EP 或其他资源的转换消耗`);
  }
  assert.match(tooltip, /只叙述它自身的持续流/, '需保留资源自身流的口径说明');
});

test('所有非 EP 顶栏资源走资源自身悬浮', () => {
  assert.match(main, /\['rp', 'pt', 'dm', 'faith', 'es', 'devotion', 'starcps', 'ember', 'vs', 'merit'\]\.includes\(kind\)/,
    '非 EP 资源不能回退到 EP 产出/消耗气泡');
  assert.match(tooltip, /当前没有持续流/, '无自身持续流时应明确说明，而非伪造 0/s');
});
