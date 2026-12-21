// 5.1.0-alpha 三补反馈结构守卫：①删除深入探索状态块（探索进度/已获 DM/已获 VS/当前腐化）；
// ②玩家可见「深渊科技」统一改「科技」；③当前大模块 tab（.btn.on）hover 不变色。
// 全部为展示层，玩法/数值/门控/计时零改动。
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const root = new URL('../', import.meta.url);
const read = p => readFileSync(new URL(p, root), 'utf8');
const stripJs = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const stripHtml = s => s.replace(/<!--[\s\S]*?-->/g, '');

test('v513-U1 深入探索状态块已从裂隙面板下线', () => {
  const rift = stripJs(read('src/modules/rift.js'));
  for (const label of ['探索进度', '已获 DM', '已获 VS', '当前腐化', '紧急脱出会放弃']) {
    assert.ok(!rift.includes(label), `renderRiftPanel 不应再输出「${label}」`);
  }
  assert.ok(!/progressBar/.test(rift), 'progressBar 导入应随状态块一并删除');
  // 左列挂卡与紧急脱出入口仍在（不能随状态块一起下线）
  const main = stripJs(read('src/main.js'));
  assert.match(main, /expStatus\.textContent = `🌌 深入裂隙/, '左列挂卡探索状态应保留');
  const html = read('index.html');
  assert.match(html, /id="abort-rift-ex"/, '紧急脱出按钮应保留');
});

test('v513-U2 玩家可见「深渊科技」统一改「P房」', () => {
  const pane = stripHtml(read('index.html')).match(/<div class="tab-pane" id="tab-rift-tab">([\s\S]*?)\n {8}<\/div>/)?.[1] ?? '';
  assert.match(pane, /id="dm-shop-title">P房</, '分区标题应为「P房」');
  const access = stripJs(read('src/core/access.js'));
  assert.match(access, /'dm\.shop':\s*\{\s*label: 'P房'/, 'dm.shop 标签应为 P房');
  assert.match(access, /starChart\('P房需先开启星际'\)/, '门禁理由应改 P房');
  const wiki = read('src/data/wiki.js');
  assert.ok(!/深渊科技/.test(wiki), 'Wiki 不应残留「深渊科技」');
  const rift = stripJs(read('src/modules/rift.js'));
  assert.match(rift, /探采平台与 P房 入口已开放/, '首裂日志应改 P房');
  const mirror = read('src/data/mirror.js');
  assert.ok(!/深渊科技/.test(mirror), '镜像契约文案应改科技');
});

test('v513-U3 当前大模块 tab 的 hover 不变色', () => {
  const css = stripJs(read('src/style.css'));
  assert.match(css, /\.tabs \.btn\.on:not\(:disabled\):hover\s*\{[\s\S]*?background: linear-gradient\(135deg, #2757a6, #58a6ff\)/,
    '应有针对选中 tab 的 hover 覆盖规则（锁回蓝底）');
  const block = css.match(/\.tabs \.btn\.on:not\(:disabled\):hover\s*\{([\s\S]*?)\}/)?.[1] ?? '';
  assert.match(block, /border-color: var\(--accent\)/, '选中 tab hover 边框应锁回');
  assert.match(block, /box-shadow: 0 0 14px rgba\(88, 166, 255, 0\.30\)/, '选中 tab hover 发光应锁回');
  assert.match(block, /color: #fff/, '选中 tab hover 字色应锁回');
});
