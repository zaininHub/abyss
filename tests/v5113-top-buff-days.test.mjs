// v5.1.13 顶栏加成/减益状态游戏天化（源码级守卫，配合 v5113-top-buff-days-browser.mjs）。
// 游戏里没有「分钟」概念：顶栏 #h-buff 的剩余时长必须走 fmtSecDays（游戏天），不得再拼「X分Y秒」。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8');
// 注释里允许留历史口径（「旧文案下限 10 分钟」这类说明），只对代码/玩家可见字符串做断言
const stripComments = s => s
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .split('\n').map(l => l.replace(/\/\/.*$/, '')).join('\n');

test('顶栏 buff 剩余时长改游戏天：不再拼「X分Y秒」', () => {
  const main = read('../src/main.js');
  assert.ok(!/\$\{mins\}分\$\{secs\}秒/.test(main), '旧的「分秒」拼接必须下线');
  assert.ok(!/const mins = Math\.floor\(left \/ 60\)/.test(main), '分钟换算分支必须下线');
  assert.match(main, /const timeStr = fmtSecDays\(left\)/, '顶栏时长走 fmtSecDays（与裂隙/深潜同源）');
  // fmtSecDays 仍由 rift.js 单源导出，main.js 必须导入它
  assert.match(main, /fmtSecDays/, 'main.js 应导入 fmtSecDays');
});

test('顶栏 buff 结构不变：增益 buff-on / 减益 buff-off 两态都还在', () => {
  const main = read('../src/main.js');
  assert.match(main, /buff-tag buff-on">全局\+\$\{Math\.round\(\(S\.buffMult - 1\) \* 100\)\}%（\$\{timeStr\}）/, '增益态保留幅度+时长');
  assert.match(main, /buff-tag buff-off">产出-\$\{Math\.round\(\(1 - S\.buffMult\) \* 100\)\}%（\$\{timeStr\}）/, '减益态保留幅度+时长');
  assert.match(main, /if \(now < S\.buffUntil\)/, '计时判定仍读游戏时钟 gameNow');
});

test('哨站卡文案与真实下限对齐（1 游戏天），且无「10 分钟」残留', () => {
  const balance = stripComments(read('../src/data/balance.js'));
  assert.match(balance, /sentinel: \{ name: '裂隙哨站'[\s\S]{0,80}最短 1 游戏天/, '哨站描述按实际下限写');
  assert.ok(!balance.includes('下限 10 分钟'), '旧「下限 10 分钟」既残留分钟口径又与实现不符');
  // 真实下限：6 游戏天一次，逐级 -25% 五级 → 落到下限 1 游戏天
  assert.match(balance, /spawnSec: 6 \* 600/, 'spawnSec 仍以游戏天（×600）定义');
});
