// v4.6.2 重构验收（第三刀）：商店单卡 HTML 片段抽到 src/ui/shopItemView.js。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { levelCountText, lockedItemHtml, itemHtml, maxedItemHtml } = await import('../src/ui/shopItemView.js');

test('v4.6.2 levelCountText：满级项 Lv.n/max，普通项 ×n', () => {
  assert.equal(levelCountText(3, 20), 'Lv.3/20');
  assert.equal(levelCountText(3, 0), '×3');
});

test('v4.6.2 锁定卡不泄露名字/效果/成本', () => {
  const html = lockedItemHtml('第 3 章后开放');
  assert.ok(html.includes('???'));
  assert.ok(html.includes('第 3 章后开放'));
  assert.ok(!html.includes('EP/s'));
});

test('v4.6.2 可购卡结构：name/count/desc/cost 四段齐全，单位可拼', () => {
  const html = itemHtml({ name: '涂鸦', level: '×3', desc: '1.2K EP/s', cost: '120', unit: '' });
  for (const cls of ['class="name"', 'class="count mono"', 'class="desc"', 'class="cost mono"']) assert.ok(html.includes(cls), cls);
  assert.ok(html.includes('涂鸦') && html.includes('×3') && html.includes('120'));
  assert.ok(itemHtml({ name: 'x', level: '×1', desc: 'd', cost: '9', unit: ' DM' }).includes('9 DM'));
});

test('v4.6.2 满级卡：Lv.min(lv,max)/max 满 + 已满级', () => {
  const html = maxedItemHtml({ name: '存储节点', lv: 25, maxLevel: 20, desc: 'EP 存储上限 +1.2K' });
  assert.ok(html.includes('Lv.20/20 满'));
  assert.ok(html.includes('已满级'));
});

test('v4.6.2 架构守卫：shop.js 不再内联单卡模板，必须引用 view 层', () => {
  const shop = readFileSync(new URL('../src/modules/shop.js', import.meta.url), 'utf8');
  assert.ok(shop.includes("from '../ui/shopItemView.js'"));
  assert.ok(!shop.includes('<div class="name"><span>???</span></div>'), '锁定卡模板不得回流');
  assert.ok(!/Lv\.\$\{Math\.min\(owned, u\.maxLevel\)\}/.test(shop), '满级卡模板不得回流');
  // v5.2.3：旧四档载具锁定卡随面板撤下，剩余两处锁定卡仍统一走 view 层。
  assert.ok((shop.match(/lockedItemHtml\(/g) || []).length >= 2, '锁定卡统一走 lockedItemHtml');
});
