// 5.3 资源注册表不变量：层级、父子、顶栏白名单。
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  RESOURCE_REGISTRY, RESOURCES, topBarResourceIds, validateResourceRegistry,
} from '../src/data/resources.js';
import { GAMEPLAYS, primaryOf, subResourcesOf } from '../src/data/gameplays.js';

test('资源注册表：自检无错误', () => {
  assert.deepEqual(validateResourceRegistry(), []);
});

test('资源注册表：子货币必须有玩法主资源作为 parent', () => {
  for (const [id, def] of Object.entries(RESOURCE_REGISTRY)) {
    if (def.layer !== 'sub') continue;
    const parent = RESOURCE_REGISTRY[def.parent];
    assert.equal(parent?.layer, 'gameplay', `${id} 的 parent 必须是 gameplay`);
    assert.equal(parent.owner, def.owner, `${id} 与 parent 必须同属一个玩法`);
  }
});

test('顶栏白名单：只有 EP/RP 与玩法主资源', () => {
  const ids = topBarResourceIds();
  for (const id of ids) {
    const def = RESOURCE_REGISTRY[id];
    assert.ok(def.layer === 'base' || def.layer === 'gameplay', `${id} 不应上顶栏`);
  }
  assert.ok(ids.includes('ep') && ids.includes('rp'));
  assert.ok(!ids.includes('es') && !ids.includes('pp') && !ids.includes('ember'));
});

test('六玩法：主资源唯一且子货币都有归属', () => {
  for (const g of GAMEPLAYS) {
    assert.equal(RESOURCE_REGISTRY[g.primary]?.owner, g.id, `${g.id} 主资源归属错误`);
    assert.equal(primaryOf(g.id), g.primary);
    assert.deepEqual(subResourcesOf(g.id), g.subs);
  }
});

test('旧 RESOURCES 展示表保持六项兼容', () => {
  assert.deepEqual(Object.keys(RESOURCES).sort(), ['dm', 'ep', 'es', 'fa', 'pt', 'rp']);
});
