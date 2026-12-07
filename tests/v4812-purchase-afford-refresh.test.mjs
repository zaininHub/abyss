// v4.8.12 反馈⑤：购买项在「买了一件后余额不足」时必须灰显。
//
// 既有缺口：
//   · 永恒矩阵（ES 升级）只有购后单卡原地更新，其余卡余额不足仍显示可购；
//   · 离线升级（RP+EP 一次性项）同样只更新购后单卡。
// 两者都不在 300ms 全局可购态快刷的覆盖清单里，因此会一直亮着。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'fs';

const techSrc = readFileSync(new URL('../src/modules/tech.js', import.meta.url), 'utf8');
const shopSrc = readFileSync(new URL('../src/modules/shop.js', import.meta.url), 'utf8');
const frameSrc = readFileSync(new URL('../src/systems/frameSystems.js', import.meta.url), 'utf8');

test('P1 永恒矩阵：所有卡按当前 ES 重算灰态，且购买后立即刷新同面板', () => {
  assert.match(techSrc, /export function refreshEternalAffordability\(\)/);
  assert.match(techSrc, /for \(const \[id, el\] of eternalEls\)/);
  assert.match(techSrc, /el\.classList\.toggle\('locked', !maxed && !afford\)/);
  assert.match(techSrc, /updateEternalItem\(e\);[\s\S]*?refreshEternalAffordability\(\);/, '购买后立即刷新其余卡');
});

test('P2 离线升级：所有卡按当前 RP/EP 重算灰态，且购买后立即刷新', () => {
  assert.match(shopSrc, /export function refreshOfflineAffordability\(\)/);
  assert.match(shopSrc, /querySelectorAll\('\.off-upg\[data-buy\]'\)/);
  assert.match(shopSrc, /el\.style\.opacity = can \? '' : '0\.5'/);
  assert.match(shopSrc, /refreshOfflineAffordability\(\);[^\n]*买掉一项/, '购买后立即刷新其余卡');
});

test('P3 两项都接入 300ms 可购态快刷（余额变化即时同步）', () => {
  assert.match(frameSrc, /refreshTechState\(\);\s*\n\s*refreshEternalAffordability\(\);/);
  assert.match(frameSrc, /refreshShopAffordability\(\);\s*\n\s*refreshOfflineAffordability\(\);/);
  assert.match(frameSrc, /import \{ refreshShopAffordability, refreshShopChain, refreshOfflineAffordability \} from '\.\.\/modules\/shop\.js'/);
  assert.match(frameSrc, /import \{ refreshTechState, refreshEternalAffordability \} from '\.\.\/modules\/tech\.js'/);
});
