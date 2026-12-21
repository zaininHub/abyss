// v4.6.53 反馈：满仓/怠工可观测性（源码级锁 + 语义锚）
// ① lazyPendSec——怠工前 60s 倒计时数据源（isLazy 同口径防御）
// ② 四态行「将怠工」态 + 气泡色表（触发前不再静默）
// ③ 浮窗：怠工倒计时说明 + 满仓丢弃说明（产出照常显示、超出部分被丢弃）
// ④ 深渊潮汐行恒显示——四相位必经 ×1.00，行不再凭空消失（「找不到降点」主因之一）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const stripComments = (s) => s.replace(/\/\/[^\n]*/g, '');

test('R1 lazyPendSec：isLazy 同口径防御 + afterSec 余量', () => {
  const eco = stripComments(read('src/modules/economy.js'));
  assert.ok(/export function lazyPendSec\(st = S\)/.test(eco), 'lazyPendSec 应导出');
  assert.ok(/lazyPendSec[\s\S]{0,200}if \(isLazy\(st\) \|\| !\(st\.lazySince > 1e12\)\) return null;/.test(eco),
    '倒计时必须与 isLazy 同口径（脏值 <1e12 视为未计时，已懒惰返回 null）');
  assert.ok(/B\.lazy\?\.afterSec \|\| 60/.test(eco), '倒计时时长应读 BALANCE.lazy.afterSec');
});

test('R2 四态行「将怠工」：排在四态之后（欠薪/休眠/流失优先）+ 气泡色表收录', () => {
  const main = stripComments(read('src/main.js'));
  assert.ok(/txt = '将怠工'/.test(main), '四态行应有将怠工分支');
  // 分支顺序：losing 分支在前、将怠工紧随（正在生效的惩罚优先于预告）
  const losingIdx = main.indexOf("txt = '流失预警'");
  const pendIdx = main.indexOf("txt = '将怠工'");
  const lazyIdx = main.indexOf("txt = '懒惰'");
  assert.ok(losingIdx > 0 && pendIdx > losingIdx, '将怠工应排在流失预警之后');
  assert.ok(lazyIdx > 0 && lazyIdx < pendIdx, '懒惰（已触发）分支在前，优先于将怠工（预告）');
  assert.ok(/'将怠工': 'w-warn'/.test(main), 'WAGE_TIP_CLS 应收录将怠工（黄）');
  assert.ok(/isLazy, lazyPendSec,/.test(main), 'main.js 应从 economy 引入 lazyPendSec');
});

test('R3 浮窗：倒计时说明 + 满仓丢弃说明（else-if 不并存）', () => {
  const main = stripComments(read('src/main.js'));
  assert.ok(!/产出 ×\$\{BALANCE\.lazy\.prodMult\}/.test(main),
    'v5.1.12：怠工两向倍率属机制细节，已从文案删除');
  assert.ok(/EP 即将满仓，线程即将怠工/.test(main), '满仓前保留一句可观察提示');
  assert.ok(/EP 已满仓，花掉 EP 后恢复积累/.test(main), '满仓后保留一句可操作提示');
  assert.ok(/if \(pendLeft !== null\) \{[\s\S]*?\} else if \(S\.ep >= epStorageCap\(\) - 1e-6\) \{/.test(main),
    '倒计时与满仓说明应互斥（倒计时优先）');
});

test('R4 潮汐行恒显示：multBreakdown 中不再有 `tide !== 1` 门控', () => {
  const eco = stripComments(read('src/modules/economy.js'));
  assert.ok(/const tide = tideMult\('ep', st\);\s*parts\.push\(`深渊潮汐/.test(eco),
    '潮汐行应无条件 push（×1.00 平潮也显示）');
  assert.ok(!/if \(tide !== 1\) parts\.push\(`深渊潮汐/.test(eco), '不得再按 !==1 门控潮汐行');
});
