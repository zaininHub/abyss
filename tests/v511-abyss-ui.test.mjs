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

test('v511-U1 深渊页子页签结构：总览 / 赛车 / 裂隙 / 遗物（v5.2.18 撤探采、P房移入赛车），各分区 id 保留', () => {
  const html = stripHtml(read('index.html'));
  const pane = html.slice(html.indexOf('id="tab-rift-tab"'), html.indexOf('id="tab-mirror"'));
  // v5.2.11：参照星际做局部子页签；v5.2.18：「探采」并入总览、P房移入赛车 → 四个 subpane 顺序固定
  const subs = ['overview', 'race', 'rift', 'relics'];
  const subPos = subs.map(k => pane.indexOf(`data-abyss-subtab="${k}"`));
  assert.ok(subPos.every(p => p >= 0), `深渊子页签缺失：${JSON.stringify(subs.map((k, i) => [k, subPos[i]]))}`);
  for (let i = 1; i < subPos.length; i++) assert.ok(subPos[i] > subPos[i - 1], `${subs[i]} 子页签应在 ${subs[i - 1]} 之后`);
  assert.ok(!pane.includes('data-abyss-subtab="probe"'), '「探采」小分类应撤掉');
  assert.ok(pane.includes('id="abyss-subtabs"'), '应有子页签挂载点');
  // 分区归属：总览 = 子资源行 + 探采平台；赛车 = 赛车 + P房（含购车入口）；裂隙 / 遗物各自独立
  const paneAt = id => pane.indexOf(`data-abyss-subtab="${id}"`);
  const seg = (a, b) => pane.slice(paneAt(a), paneAt(b));
  const overview = seg('overview', 'race');
  const race = seg('race', 'rift');
  const rift = seg('rift', 'relics');
  const relics = seg('relics');
  for (const id of ['abyss-subres', 'probe-title', 'probe-switch-host', 'vehicle-title', 'vehicle-collect', 'vehicle-shop']) {
    assert.ok(overview.includes(`id="${id}"`), `探采平台分区 ${id} 应并入总览子页`);
  }
  for (const id of ['race-title', 'race-panel', 'dm-shop-title', 'race-car-shop', 'dm-shop']) {
    assert.ok(race.includes(`id="${id}"`), `P房 / 赛车分区 ${id} 应在赛车子页`);
  }
  assert.ok(rift.includes('id="abyss-rift-sec-title"') && rift.includes('id="rift-tab-panel"'), '裂隙子页分区保留');
  assert.ok(relics.includes('id="relic-title"') && relics.includes('id="relics-panel"'), '遗物子页分区保留');
  // 全部内部 id 保留（分区归属变化，但 id 不丢）
  const ids = ['abyss-subres', 'vehicle-title', 'abyss-rift-sec-title', 'rift-tab-panel', 'dm-shop-title', 'dm-shop', 'relic-title', 'relics-panel', 'race-title', 'race-panel'];
  const pos = ids.map(id => pane.indexOf(`id="${id}"`));
  assert.ok(pos.every(p => p >= 0), `深渊 pane 缺分区：${JSON.stringify(ids.map((id, i) => [id, pos[i]]))}`);
  assert.match(pane, /id="abyss-rift-sec-title">裂隙强化</, '裂隙类目应改「裂隙强化」');
  assert.match(pane, /id="dm-shop-title">P房</, '商店标题应改「P房」');
  assert.match(pane, /id="relic-title">遗物</, '遗物标题应只写「遗物」');
  assert.ok(!pane.includes('id="abyss-rift-title"'), '旧标题「深渊裂隙」应删除');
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
