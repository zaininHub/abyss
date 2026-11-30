import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = p => readFileSync(join(ROOT, p), 'utf8');

test('v4.6.13 已迁移模块：函数接受显式 state（st = S）', () => {
  for (const [file, fn] of [
    ['src/core/research.js', 'researchMult'],
    ['src/modules/wages.js', 'tickWages'],
    ['src/modules/vehicles.js', 'tickVehicleCollect'],
    ['src/modules/offline.js', 'applyOffline'],
    ['src/modules/crew.js', 'renderCrewPanel'],
    ['src/modules/threadBinding.js', 'tickThreads'],
    ['src/modules/story.js', 'renderStoryBar'],
  ]) {
    const src = read(file);
    assert.ok(src.includes('st = S'), `${file} 未接显式 state`);
    assert.match(src, new RegExp(`function ${fn}\\([^)]*st = S`), `${file}#${fn} 缺 st 参数`);
  }
  // tasks 的既有约定是 s（不是 st）
  assert.match(read('src/modules/tasks.js'), /function chapterId\(s = S\)/);
});

test('v4.6.15 economy.js：所有导出函数都接受显式 state', () => {
  const src = read('src/modules/economy.js');
  const bad = [];
  for (const m of src.matchAll(/^export function (\w+)\(([^)]*)\)/gm)) {
    if (!/st = S/.test(m[2])) bad.push(m[1]);
  }
  assert.deepEqual(bad, [], `economy 导出函数缺 st 参数：${bad.join(', ')}`);
});

test('v4.6.13 已迁移模块不再在函数体内直写模块级 S', () => {
  for (const file of ['src/core/research.js', 'src/modules/wages.js', 'src/modules/vehicles.js', 'src/modules/offline.js', 'src/modules/crew.js', 'src/modules/threadBinding.js']) {
    const src = read(file).replace(/^import[^;]*;/gm, '');
    assert.ok(!/\bS\./.test(src), `${file} 仍直接读写模块级 S`);
  }
});

test('v4.6.16 QA 面的 esCost 必须是 economy 单参包装（读 S.eternal），不能是 data 的双参版', () => {
  const qa = read('src/core/qaSurface.js');
  assert.match(qa, /import \{[^}]*\besCost\b[^}]*\} from '\.\.\/modules\/economy\.js'/,
    'esCost 应从 economy 引入（单参包装）');
  assert.ok(!/import \{[^}]*\besCost\b[^}]*\} from '\.\.\/data\/eternals\.js'/.test(qa),
    'esCost 不能从 data/eternals 引入（双参版，推演调用会 undefined[e.id]）');
});
