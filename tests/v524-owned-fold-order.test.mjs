// v5.2.4 反馈：设施区「已建成 ×N」收起框必须重挂到所有卡片之后（不再跑顶层）。
// 源码守卫：对齐 tech.js「默认挂顶部、重挂底部」范式，main.js 设施渲染块在
//   renderAtriumDistill/renderHatchUpgrade/renderProbeUpgrade 之后把 owned-header/owned-box 追加到末尾。
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const read = p => readFileSync(ROOT + p, 'utf8');

test('v5.2.4-A 设施「已建成」收起框重挂到底部（源码守卫）', () => {
  const main = read('src/main.js');
  // 切片：设施渲染块（renderBuildings → 三张转化卡 → 重挂 → bldT）
  const block = main.slice(
    main.indexOf("if (bldEl) {"),
    main.indexOf("const v21El"),
  );
  assert.ok(block.includes("renderProbeUpgrade(bldEl)"), '三张转化卡渲染仍在块内');
  assert.match(block, /querySelector\('\.owned-header'\)/, '需定位已建成收起框头');
  assert.match(block, /appendChild\(bldOwnedH\)/, '已建成头重挂到末尾');
  assert.match(block, /appendChild\(bldOwnedBox\)/, '已建成框重挂到末尾');
  // 重挂必须在三张转化卡之后
  const probeAt = block.indexOf("renderProbeUpgrade(bldEl)");
  const dockAt = block.indexOf("appendChild(bldOwnedH)");
  assert.ok(dockAt > probeAt, '重挂必须发生在所有卡片渲染之后');
});

test('v5.2.4-B 折叠绑定与兄弟顺序禁改区未被触碰', () => {
  const shop = read('src/modules/shop.js');
  assert.match(shop, /function foldSiblings\(titleEl, hide\)/, 'foldSiblings 保留');
  assert.match(shop, /export function bindFoldToggle\(titleEl\)/, 'bindFoldToggle 保留');
  const html = read('index.html');
  const iBld = html.indexOf('id="bld-title"');
  const iList = html.indexOf('id="building-list"');
  const iThread = html.indexOf('id="thread-title"');
  assert.ok(iBld < iList && iList < iThread, 'bld-title < building-list < thread-title 兄弟顺序保持');
});
