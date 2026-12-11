// 5.1.0-alpha 深渊模块优化结构守卫：
// ① 遗物改名 + 去嵌套框；② 删裂隙统计三行；③ 裂隙等级并入裂隙科技；
// ④ 深渊商店改名深渊科技；⑤ 探采平台移到子资源行下方。
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const root = new URL('../', import.meta.url);
const read = p => readFileSync(new URL(p, root), 'utf8');
const stripHtml = s => s.replace(/<!--[\s\S]*?-->/g, '');
const stripJs = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

test('v511-U1 深渊页签顺序：子资源 → 探采平台 → 赛车 → 裂隙强化 → P房 → 遗物', () => {
  const html = stripHtml(read('index.html'));
  const pane = html.match(/<div class="tab-pane" id="tab-rift-tab">([\s\S]*?)\n {8}<\/div>/)?.[1] ?? '';
  const ids = ['abyss-subres', 'vehicle-title', 'abyss-rift-sec-title', 'rift-tab-panel', 'dm-shop-title', 'dm-shop', 'relic-title', 'relics-panel'];
  const pos = ids.map(id => pane.indexOf(`id="${id}"`));
  assert.ok(pos.every(p => p >= 0), `深渊 pane 缺分区：${JSON.stringify(ids.map((id, i) => [id, pos[i]]))}`);
  for (let i = 1; i < pos.length; i++) assert.ok(pos[i] > pos[i - 1], `${ids[i]} 应在 ${ids[i - 1]} 之后`);
  assert.match(pane, /id="abyss-rift-sec-title">裂隙强化</, '裂隙类目应改「裂隙强化」');
  assert.match(pane, /id="dm-shop-title">P房</, '商店标题应改「P房」');
  const rp = pane.indexOf('id="race-title"');
  assert.ok(rp > pane.indexOf('id="vehicle-title"') && rp < pane.indexOf('id="abyss-rift-sec-title"'),
    '赛车类目应紧跟探采平台、在裂隙强化之前');
  assert.ok(pane.includes('id="race-panel"'), '赛车类目应有独立挂载点');
  assert.match(pane, /id="relic-title">遗物</, '遗物标题应只写「遗物」');
});

test('v511-U2 裂隙统计三行下线，且帧系统不再原地刷 new 下次裂隙', () => {
  const rift = stripJs(read('src/modules/rift.js'));
  const frame = stripJs(read('src/systems/frameSystems.js'));
  for (const label of ['封印次数', '裂隙间隔']) {
    assert.ok(!rift.includes(label), `renderRiftPanel 不应再输出「${label}」`);
  }
  assert.ok(!/id="rift-eta-tab"/.test(rift), '「下次裂隙」统计行 id 应删除');
  assert.ok(!/rift-eta-tab|riftEtaSec|fmtEta/.test(frame), '帧系统不应再维护深渊页签的「下次裂隙」行');
});

test('v511-U3 子资源行拆到 #abyss-subres，裂隙等级行排在面板首位（类目标题在面板外）', () => {
  const src = stripJs(read('src/modules/rift.js'));
  assert.match(src, /getElementById\('abyss-subres'\)/, '子资源行应写入独立挂载点');
  assert.ok(!/container\.innerHTML = `\$\{subResRow\}/.test(src), '裂隙面板不应再内联子资源行');
  assert.ok(!/font-size:11px[^`]*>裂隙科技</.test(src), '面板内 11px 小字标题应删除（已升为 h3）');
  const level = src.indexOf('let html = levelRow');
  assert.ok(level >= 0, '裂隙等级行应是面板内容的第一个片段');
});

test('v511-U4 遗物区去嵌套框，空态文案同步更名', () => {
  const src = read('src/modules/relics.js');
  assert.ok(!/class="panel"[^>]*style="padding:14px"/.test(src), '遗物面板不应再套 .panel 外框');
  assert.ok(!/深渊遗物/.test(src), '遗物文案不应残留「深渊遗物」');
  assert.ok(!/html \+= '<\/div>'/.test(src), '净化节点/遗物外层包装 div 应删除');
});

test('v511-U5 访问层与用户文案同步更名', () => {
  const access = stripJs(read('src/core/access.js'));
  assert.match(access, /'dm\.shop':\s*\{\s*label: 'P房'/, 'dm.shop 标签应改 P房');
  assert.match(access, /'relic\.buy':\s*\{\s*label: '遗物'/, 'relic.buy 标签应改遗物');
  const wiki = read('src/data/wiki.js');
  assert.ok(!/深渊商店|深渊遗物/.test(wiki), 'Wiki 用户文案不应残留旧名');
});
