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

test('P2 离线升级已下线：不再有灰态快刷入口（改回归礼包）', () => {
  assert.ok(!/refreshOfflineAffordability/.test(shopSrc), 'shop 不应再有离线灰态刷新');
  assert.ok(!/refreshOfflineAffordability/.test(frameSrc), '300ms 快刷不应再挂离线');
});

test('P3 永恒矩阵接入 300ms 可购态快刷（余额变化即时同步）', () => {
  assert.match(frameSrc, /refreshTechState\(\);\s*\n\s*refreshEternalAffordability\(\);/);
  assert.match(frameSrc, /import \{ refreshTechState, refreshEternalAffordability \} from '\.\.\/modules\/tech\.js'/);
});
