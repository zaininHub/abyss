// v5.1.0-alpha 反馈（12-10 七补）：
//   ①「设施」类目标题回到卡片列表上方（撤销上一版的「收起条下移」）——内容不该跑到类目标题上面；
//   ②「星际同调」文案去术语重写（不再写「产出基座」），且一次性解锁项不再拼「+100%」；
//   ③「裂隙科技」改名「裂隙强化」，并升级为 h3 与深渊内其余类目同字号（13px / cyan）。
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const root = new URL('../', import.meta.url);
const read = p => readFileSync(new URL(p, root), 'utf8');
const stripJs = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const stripHtmlComments = s => s.replace(/<!--[\s\S]*?-->/g, '');

const { BALANCE } = await import('../src/data/balance.js');

test('v516-U1 设施类目标题在列表上方，折叠回到标准范式', () => {
  const html = read('index.html');
  assert.ok(html.indexOf('id="bld-title"') < html.indexOf('id="building-list"'),
    '静态 HTML：h3#bld-title 必须在 #building-list 之前');
  const shop = stripJs(read('src/modules/shop.js'));
  assert.match(shop, /bindFoldToggle\(bldTitle\);/, '设施标题走标准折叠绑定');
  assert.ok(!/afterEl/.test(shop), 'bindFoldToggle 不应再保留「下移」参数');
  assert.match(shop, /function foldSiblings\(titleEl, hide\) \{\s*let sib = titleEl\.nextElementSibling;/,
    'foldSiblings 应回到「向下折叠兄弟」的标准实现');
});

test('v516-U2 星际同调文案去术语，一次性解锁项不拼百分比', () => {
  const u = (BALANCE.researchUpgs || []).find(x => x.id === 'rp_sync');
  assert.ok(u, '星际同调研究项缺失');
  // v5.2.0（反馈 6）：改为结果句，不再写「25% / 18%」这种需要玩家自己换算的系数
  assert.equal(u.desc, 'RP / PT 上限跟随 EP 上限提高（RP +5%、PT +3%）');
  assert.ok(!/产出基座|联动/.test(u.desc), '不应再出现「产出基座 / 联动」等内部术语');
  const shop = stripJs(read('src/modules/shop.js'));
  assert.match(shop, /maxed \|\| !u\.fx \|\| u\.cap === 1/, 'cap=1 的一次性解锁项应直接展示 data desc，不再拼 +100%');
});

test('v516-U3 裂隙类目改名「裂隙强化」并升为 h3（字体与其余类目统一）', () => {
  const html = stripHtmlComments(read('index.html'));
  assert.ok(/id="abyss-rift-sec-title">裂隙强化</.test(html), '类目标题应为 h3「裂隙强化」');
  assert.ok(!/裂隙科技/.test(html), 'index.html 不应残留「裂隙科技」');
  // 深渊四类目共用 abyss-cat 类
  for (const id of ['vehicle-title', 'abyss-rift-sec-title', 'dm-shop-title', 'relic-title']) {
    const re = new RegExp(`class="abyss-cat[^"]*"[^>]*id="${id}"|id="${id}"[^>]*class="abyss-cat`);
    assert.ok(re.test(html), `${id} 应带 abyss-cat 类`);
  }
  const css = read('src/style.css');
  assert.match(css, /#tab-rift-tab \.abyss-cat\s*\{[\s\S]{0,220}font-size: 13px/, '深渊类目应统一 13px（v5.2.11 子页签后去掉 > 直子选择器）');
  // 面板内不再输出 11px 小字标题
  const rift = stripJs(read('src/modules/rift.js'));
  assert.ok(!/font-size:11px[^`]*>裂隙科技</.test(rift), '面板内 11px 小字标题应删除');
  assert.match(rift, /getElementById\('abyss-rift-sec-title'\)/, '面板应按门控显隐类目标题');
});
