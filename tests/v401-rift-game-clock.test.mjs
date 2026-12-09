// v4.0.1 反馈①：裂隙深入倒计时从 Date.now()（真实时间）改为 dt 累计在线秒（游戏时钟）。
// 时长不变（delveDurSec=60 在线秒 = 0.1 游戏天），EP/腐化费率零改动；暂停 / 弹框 / 后台挂起冻结。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const riftSrc = read('src/modules/rift.js');
const mainSrc = read('src/main.js');
const stateSrc = read('src/state.js');
const schemaSrc = read('src/core/stateSchema.js');

const { riftExpeditionRemainSec } = await import(pathToFileURL(join(ROOT, 'src/modules/rift.js')).href);

test('G1 深入启动写 remainSec（在线秒），不再写 Date.now() 绝对截止', () => {
  const delve = riftSrc.match(/export function delveRift\(\)[\s\S]*?\n\}/)?.[0] || '';
  assert.match(delve, /remainSec: BALANCE\.rift\.delveDurSec/, '启动即以配置时长初始化游戏时钟');
  assert.doesNotMatch(delve, /until:\s*Date\.now\(\)/, '不得再写真实时间绝对截止');
});

test('G2 逐帧结算只读 remainSec 并随 dt 递减，判定路径无真实时间', () => {
  const settle = riftSrc.match(/function settleRiftExpedition\(dt\)[\s\S]*?\n\}/)?.[0] || '';
  assert.match(settle, /const remain = riftExpeditionRemainSec\(ex\);/);
  assert.doesNotMatch(settle, /Date\.now\(\)/, '结算路径不得混用 Date.now()');
  assert.match(settle, /ex\.remainSec = Math\.max\(0, remain - dt\);/, '剩余时长随游戏 dt 递减');
});

test('G3 费率零改动：EP 消耗 / DM 产出 / 腐化仍按 dt，时长常量不变', () => {
  const settle = riftSrc.match(/function settleRiftExpedition\(dt\)[\s\S]*?\n\}/)?.[0] || '';
  assert.match(settle, /riftDelveEpPerSec\(lv\) \* dt/, 'EP 消耗仍按 dt');
  assert.match(settle, /\* rewardMul \* leaderGlobalMult\(\) \* dt/, 'DM 产出仍按 dt');
  assert.match(settle, /riftDelveCorruptPerSec\(lv\) \* dt/, '腐化仍按 dt');
  const balance = read('src/data/balance.js');
  assert.match(balance, /delveDurSec: 60\b/, '时长常量保持 60 在线秒');
  assert.match(settle, /ex\.remainSec = Math\.max\(0, remain - dt\);/);
});

test('G4 riftExpeditionRemainSec：新旧口径同读，旧 until 折算一次后清除', () => {
  assert.equal(riftExpeditionRemainSec(null), 0);
  assert.equal(riftExpeditionRemainSec({ remainSec: 42 }), 42);
  assert.equal(riftExpeditionRemainSec({ remainSec: 0 }), 0);
  const now = Date.now();
  const legacy = { until: now + 30000, level: 1 };
  const left = riftExpeditionRemainSec(legacy);
  assert.ok(left >= 29 && left <= 30, `旧 until 折算剩余在线秒约 30，实际 ${left}`);
  assert.equal(legacy.until, undefined, '折算后删除 until，避免双口径残留');
  assert.equal(typeof legacy.remainSec, 'number');
  // 幂等：再读一次不再重算
  assert.equal(riftExpeditionRemainSec(legacy), legacy.remainSec);
  // 已过期旧档折算为 0，立即终局
  assert.equal(riftExpeditionRemainSec({ until: now - 500 }), 0);
});

test('G5 旧档迁移：migrateSave 把 until 折算成 remainSec', () => {
  const mig = stateSrc.match(/if \(data\.riftExpedition && typeof data\.riftExpedition === 'object'[\s\S]*?\n  \}/)?.[0] || '';
  assert.match(mig, /data\.riftExpedition\.remainSec = Math\.max\(0, \(data\.riftExpedition\.until - Date\.now\(\)\) \/ 1000\)/,
    '旧 until 减当前时刻折算剩余在线秒');
  assert.match(mig, /delete data\.riftExpedition\.until/, '折算后清除 until');
});

test('G6 暂停 / 弹框 / 渲染不再改写绝对时钟', () => {
  assert.doesNotMatch(mainSrc, /riftExpedition\.until\s*=\s*Date\.now\(\)/, 'togglePause 不再手工改写截止时间');
  assert.doesNotMatch(schemaSrc, /'riftExpedition\.until'/, '绝对时钟顺延清单不含深入倒计时');
  assert.match(mainSrc, /Math\.ceil\(riftExpeditionRemainSec\(ex\)\)/, '顶部状态读游戏时钟');
  assert.match(riftSrc, /Math\.ceil\(riftExpeditionRemainSec\(ex\)\)/, '裂隙页读游戏时钟');
});

test('G7 旧档 until 注入也能渲染（绕过 migrateSave 的兜底）', () => {
  const rift = riftSrc.match(/export function renderRiftPanel\(container\)[\s\S]*?\n\}/)?.[0] || '';
  assert.match(rift, /riftExpeditionRemainSec\(ex\)/, '渲染路径同样经游戏时钟 helper 兜底折算');
});
