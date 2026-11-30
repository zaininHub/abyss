import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = p => readFileSync(join(ROOT, p), 'utf8');
const MAIN = read('src/main.js');
const WIRING = read('src/core/moduleWiring.js');

test('v4.6.9 模块注入集中在 core/moduleWiring.js', () => {
  for (const fn of ['setToastFn', 'setWageLogFn', 'setVehicleLogFn', 'setAiLogFn', 'setRelicsLogFn',
    'setProjectLogFn', 'setReligionLogFn', 'setDelveLogFn', 'setCollapseHooks', 'setBazaarLogFn']) {
    assert.ok(WIRING.includes(fn + '('), `缺少注入 ${fn}`);
  }
  assert.ok(MAIN.includes('wireModules({ log, toast, refreshShopItem, refreshV21Item, showCollapseChoice })'));
  // main.js 不再逐个调用注入函数（避免出现两处真源）
  assert.ok(!MAIN.includes('setWageLogFn(log)'), 'main.js 仍残留逐个注入');
  assert.ok(!MAIN.includes('setBazaarToastFn(toast)'), 'main.js 仍残留逐个注入');
});
