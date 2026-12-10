// v5.1.9 反馈：裂隙卡 / 深入状态的时长一律按游戏天展示（用户截图「剩余 53s」→「剩余 0.09 游戏天」）。
//   游戏内不收秒/分口径：深入 60 秒 = 0.10 游戏天、拥抱 60 秒 = 0.10 游戏天，只是显示单位变化，
//   探索时长、产出速率、腐化增速与任何数值都不改。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fmtSecDays } from '../src/modules/rift.js';
import { SEC_PER_DAY } from '../src/core/time.js';
import { BALANCE } from '../src/data/balance.js';

const read = rel => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const stripComments = src => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

test('T1 秒 → 游戏天换算：1 游戏天 = 600 在线秒', () => {
  assert.equal(SEC_PER_DAY, 600, '游戏天基准不得漂移');
  assert.equal(fmtSecDays(600), '1.00 游戏天');
  assert.equal(fmtSecDays(60), '0.10 游戏天', '深入/拥抱 60 秒 = 0.10 游戏天');
  assert.equal(fmtSecDays(53), '0.09 游戏天', '截图里的 53s');
  assert.equal(fmtSecDays(1200), '2.00 游戏天');
});

test('T2 收尾阶段不做失义文案：不足 0.01 天按 0.01 天，0/负值按 0.00 天', () => {
  assert.equal(fmtSecDays(3), '0.01 游戏天', '避免「剩余 0.00 游戏天」');
  assert.equal(fmtSecDays(0), '0.00 游戏天');
  assert.equal(fmtSecDays(-5), '0.00 游戏天');
  assert.equal(fmtSecDays(undefined), '0.00 游戏天');
  assert.equal(fmtSecDays('abc'), '0.00 游戏天');
});

test('T3 深入探索真实时长未改：仍是 60 游戏秒（= 0.1 游戏天）', () => {
  assert.equal(BALANCE.rift.delveDurSec, 60, '只换显示单位，不动玩法时长');
});

test('T4 左列挂卡深入状态：剩余时长走游戏天，不再拼裸秒', () => {
  const main = stripComments(read('src/main.js'));
  assert.match(main, /剩余 \$\{fmtSecDays\(left\)\}/, '深入状态行应使用 fmtSecDays');
  assert.doesNotMatch(main, /深入裂隙 Lv\.\$\{ex\.level\} · 剩余 \$\{left\}s/, '旧「剩余 Ns」文案必须下线');
});

test('T5 裂隙卡三处时长（剩余 / 拥抱 / 深入）全部游戏天化', () => {
  const rift = stripComments(read('src/modules/rift.js'));
  assert.match(rift, /剩余 <span id="rift-left">\$\{fmtSecDays\(left\)\}<\/span>/, '裂隙剩余时间');
  assert.match(rift, /id="rift-dur">\$\{fmtSecDays\(embraceDurMs\(\) \/ 1000\)\}<\/span> ×5 爆发/, '拥抱时长');
  assert.match(rift, /（\$\{fmtSecDays\(BALANCE\.rift\.delveDurSec\)\}）/, '深入时长');
  assert.doesNotMatch(rift, /<span id="rift-left">\$\{left\}<\/span>s/, '旧裸秒拼写必须下线');
  assert.doesNotMatch(rift, /（60 秒）/, '旧「60 秒」必须下线');
  // 逐帧原地刷新同样走游戏天（否则重建后第一帧就被旧口径覆盖）
  assert.match(rift, /leftEl\.textContent = fmtSecDays\(/, 'rift-left 逐帧刷新');
  assert.match(rift, /durEl\.textContent = fmtSecDays\(/, 'rift-dur 逐帧刷新');
});

test('T6 深入按钮悬浮文案同样游戏天化', () => {
  const rift = stripComments(read('src/modules/rift.js'));
  assert.match(rift, /深入裂隙：\$\{fmtSecDays\(BALANCE\.rift\.delveDurSec\)\}探索/, 'title 探索时长');
  assert.doesNotMatch(rift, /深入裂隙：60 秒探索/, '旧「60 秒探索」必须下线');
});
