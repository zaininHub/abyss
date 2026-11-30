import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = p => readFileSync(join(ROOT, p), 'utf8');

test('v4.6.10 代码雨在独立模块中，main 只装配', () => {
  const main = read('src/main.js');
  const rain = read('src/ui/codeRain.js');
  assert.ok(main.includes('createCodeRain({ getS: () => S })'));
  assert.ok(!main.includes('function ensureCodeRain()'), 'main.js 仍有旧实现');
  assert.ok(rain.includes('export function createCodeRain'));
  assert.ok(rain.includes("compiler_temple"));
  assert.ok(rain.includes("document.hidden"));
});

test('v4.6.10 无画布时不启动定时器', async () => {
  const saved = globalThis.document;
  globalThis.document = { getElementById: () => null };
  try {
    const { createCodeRain } = await import('../src/ui/codeRain.js');
    const cr = createCodeRain({ getS: () => ({ upgrades: {} }) });
    assert.equal(cr.ensure(), undefined);
    assert.equal(cr.started, false);
  } finally { globalThis.document = saved; }
});
