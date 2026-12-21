// v5.4.4 反馈验收：
// ① 宗教二级页签（建筑/宗室/编年史）加大行间距与可点击面积；
// ② 仓储区卡不再展示「产出基座」文案；
// ③ 设施卡按解锁顺序 灵感工坊 → 探采平台 → 孵化工坊 排列；
// ④ 探采平台数值落在灵感工坊（-450 EP/s、+0.15/s）与孵化工坊（-6000 EP/s、+0.05 PT/s）之间。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BALANCE } from '../src/data/balance.js';

const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
const shop = readFileSync(new URL('../src/modules/shop.js', import.meta.url), 'utf8');
const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');

test('v544-1 宗教二级页签加大行间距与可点击面积', () => {
  const block = css.match(/\.religion-subtabs\s*\{[^}]*\}/)?.[0] || '';
  assert.match(block, /row-gap:\s*10px/, '子页签行间距放大到 10px');
  const tab = css.match(/\.religion-subtab\s*\{[^}]*\}/)?.[0] || '';
  assert.match(tab, /padding:\s*9px 12px/, '子页签 padding 放大可点面积');
});

test('v544-2 仓储区卡不再展示产出基座文案', () => {
  assert.ok(!/vaultParts\s*:/.test(shop), '商店不再注入产出基座片段');
  assert.ok(!/产出基座/.test(shop), '商店建筑卡不再出现内部机制术语');
});

test('v544-3 设施卡按解锁顺序排列：灵感工坊 → 探采平台 → 孵化工坊', () => {
  const callBlock = main.slice(main.indexOf('renderAtriumDistill(bldEl)'), main.indexOf('renderHatchUpgrade(bldEl)') + 30);
  const ai = callBlock.indexOf('renderAtriumDistill(bldEl)');
  const pi = callBlock.indexOf('renderProbeUpgrade(bldEl)');
  const hi = callBlock.indexOf('renderHatchUpgrade(bldEl)');
  assert.ok(ai > -1 && pi > ai && hi > pi, '主渲染顺序应为 灵感 → 探采 → 孵化');
  assert.match(shop, /const nextEl = container\.querySelector\('\.probe-platform-upg'\) \|\| container\.querySelector\('\.hatch-upg'\)/);
  assert.match(shop, /const hatchEl = container\.querySelector\('\.hatch-upg'\);\s*if \(hatchEl\) container\.insertBefore\(el, hatchEl\)/);
});

test('v544-4 设施数值按解锁顺序消耗递增、产出递减', () => {
  const dmPerSec = BALANCE.vehicles.dmRates[0] / 60;
  const probeEpPerSec = dmPerSec * BALANCE.vehicles.epPerDm;
  const atriumEp = BALANCE.atrium.epRate;
  const hatchEp = BALANCE.hatch.epPerSec;
  const hatchPt = BALANCE.hatch.epPerSec / BALANCE.hatch.epPerPt;
  assert.ok(atriumEp < probeEpPerSec && probeEpPerSec < hatchEp,
    `EP/s 应递增：${atriumEp} < ${probeEpPerSec} < ${hatchEp}`);
  assert.ok(BALANCE.atrium.rate > dmPerSec && dmPerSec > hatchPt,
    `资源/s 应递减：${BALANCE.atrium.rate} > ${dmPerSec} > ${hatchPt}`);
});
