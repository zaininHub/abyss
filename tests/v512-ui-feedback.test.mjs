// 5.1.0-alpha 反馈结构守卫：①「下一次裂隙」改游戏天；②「本级无提升」类文案下线；
// ③「设施」类目标题在列表上方（v5.1 再反馈：撤销「收起条下移」，回到与商店其他类目一致的布局）。
// 全部为展示层，数值/门控/计时零改动。
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const root = new URL('../', import.meta.url);
const read = p => readFileSync(new URL(p, root), 'utf8');
const stripJs = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const { createShopDesc } = await import('../src/ui/shopDesc.js');

test('v512-U1 裂隙挂卡倒计时按游戏天显示', () => {
  const src = stripJs(read('src/modules/rift.js'));
  assert.match(src, /import \{ gameNow, SEC_PER_DAY \}/, '应从 time.js 取游戏天常量');
  assert.match(src, /export function fmtRiftEtaDays\(sec\)/, '缺游戏天格式化函数');
  assert.match(src, /etaEl\.textContent = fmtRiftEtaDays\(riftEtaSec\(\)\)/, '#rift-eta 应改游戏天文案');
  assert.ok(!/etaEl\.textContent = fmtEta\(/.test(src), '挂卡不应再用分秒文案');
  assert.match(src, /toFixed\(2\)/, '游戏天保留两位小数');
});

test('v512-U2 商店卡不再出现「本级无提升 / 本级已达上限」', () => {
  const src = stripJs(read('src/ui/shopDesc.js'));
  assert.ok(!/本级无提升|本级已达上限/.test(src), '否定式文案必须彻底下线');
  const fmt = v => (v >= 1e3 ? (v / 1e3).toFixed(2) + 'K' : String(v));
  const d = createShopDesc({
    fmt,
    epCapAfterBuy: () => 8000, // 与当前上限相同 → 增量 0
    epStorageCap: () => 8000,
    vaultCaps: { pt_vault: () => 1200 },
    withTempLv: (_b, _id, fn) => fn(),
  });
  assert.equal(d.storageDesc({ id: 'storage' }), 'EP上限 8.00K');
  assert.equal(d.storageDesc({ id: 'pt_vault' }), 'PT 上限 1.20K');
});

test('v512-U3 设施类目标题在列表上方，折叠目标为紧随其后的列表', () => {
  const src = stripJs(read('src/modules/shop.js'));
  assert.match(src, /bindFoldToggle\(bldTitle\);/, '设施标题应走标准折叠绑定（标题在上、内容在下）');
  assert.ok(!/bindFoldToggle\(bldTitle,\s*document\.getElementById\('building-list'\)\)/.test(src), '不应再把标题下移到列表之后');
  assert.ok(!/afterEl\.after\(titleEl\)/.test(src), '「标题下移」实现应彻底移除（不死留半套逻辑）');
  const html = read('index.html');
  assert.ok(html.indexOf('id="bld-title"') < html.indexOf('id="building-list"'), '静态 HTML 中标题必须在列表之前');
});
