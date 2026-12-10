import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/modules/offline.js', import.meta.url), 'utf8');

test('v4.6.1 暂停界面：不再展示「最近离线记录」与离线收益口径文案', () => {
  assert.ok(!src.includes('最近离线记录'), '暂停页不应再渲染最近离线记录');
  assert.ok(!src.includes('回程按效率'), '暂停页不应再渲染离线收益口径文案');
  assert.ok(!src.includes('offHistory.slice'), '暂停页不再读取离线历史');
});

test('v5.1.11 暂停界面：离线面板（效率/折算上限/礼包档位表）整块下线', () => {
  assert.ok(!src.includes('当前离线效率'), '效率行已删除');
  assert.ok(!src.includes('离线折算上限'), '上限行已删除');
  assert.ok(!src.includes('renderOfflinePanel'), '面板渲染函数已移除');
  assert.ok(!src.includes('offline-upg-list'), '离线升级挂载点已移除');
});
