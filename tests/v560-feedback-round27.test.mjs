// v5.6（用户第 27 轮反馈）：
// ① 离线/暂停回归礼包在顶栏显示；
// ② 星际线程升级 CPS 不足时灰显；
// ③ 顶栏 CPS 与 DM 之间不再被 40px 最小宽度撑开；
// ④ 宗室按钮点击走原地刷新，且宗室五个动作不再触发整块重渲。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const main = read('src/main.js');
const exp = read('src/modules/expedition.js');
const rel = read('src/modules/religions.js');
const fc = read('src/modules/faithChronicle.js');
const css = read('src/style.css');
const html = read('index.html');

test('v560-1 离线回归礼包显示在顶栏', () => {
  const i = main.indexOf('returnGiftActive(S, now)');
  assert.ok(i > 0, 'renderTop 顶栏加成判断包含回归礼包');
  assert.ok(main.slice(i, i + 260).includes('回归+'), '顶栏渲染回归礼包幅度');
  assert.ok(main.includes("from './core/returnGift.js'"), 'main 引入 returnGift');
});

test('v560-2 星际线程升级 CPS 不足灰显且可即时恢复', () => {
  assert.ok(exp.includes('data-star-up="${td.id}"${upOk ? \'\' : \' disabled\'}'), '升级按钮按 CPS 置 disabled');
  assert.ok(exp.includes("panel.querySelectorAll('[data-star-up]')"), '快刷包含线程升级按钮');
  assert.ok(exp.includes('const afford = !maxed && (S.starCps || 0) >= cost;'), '可购态同一口径');
});

test('v560-3 CPS 与 DM 顶部间隔收紧', () => {
  assert.ok(css.includes('#starcps-stat > #h-starcps { min-width: 0; }'), 'CPS 数值不再固定 40px');
  assert.ok(html.indexOf('id="starcps-stat"') < html.indexOf('id="h-dm-stat"'), 'CPS 在 DM 左侧');
});

test('v560-4 宗室按钮点击原地刷新，不整块重渲', () => {
  assert.ok(rel.includes('export function refreshReligionDuty()'), '统一原地刷新入口存在');
  const handler = rel.slice(rel.indexOf('export function bindReligionPanel'));
  const branch = (needle) => {
    const i = handler.indexOf(needle);
    assert.ok(i >= 0, `找不到 ${needle}`);
    const j = handler.indexOf('\n    }', i);
    assert.ok(j > i, `${needle} 缺少分支结尾`);
    return handler.slice(i, j);
  };
  for (const needle of ["closest('[data-org-upg]')", "closest('[data-org-feed]')",
    "closest('[data-rival-duel]')", "closest('[data-duty-recruit]')", "closest('[data-org-toggle],[data-duty-off]')"]) {
    const b = branch(needle);
    assert.ok(b.includes('refreshReligionDuty()'), `${needle} 走原地刷新`);
    assert.ok(!b.includes('renderReligionPanel'), `${needle} 不整块重渲`);
  }
  for (const fn of ['feedChips', 'upgradeOrg', 'duelRivalry', 'recruitPilgrim']) {
    const i = fc.indexOf(`export function ${fn}(`);
    assert.ok(i >= 0, `缺少 ${fn}`);
    const j = fc.indexOf('\nexport function ', i + 1);
    const body = fc.slice(i, j > i ? j : fc.length);
    assert.ok(!body.includes('dirty.religion'), `${fn} 不再触发整块重渲`);
    for (const line of body.split('\n').filter(l => l.includes('chronFeed('))) {
      assert.ok(line.includes('{ dirty: false }'), `${fn} 的 feed 也不置脏`);
    }
  }
  assert.ok(fc.includes('chronFeed(txt, tag, opts = {})'), 'chronFeed 支持关闭置脏');
  assert.ok(fc.includes("if (opts.dirty !== false) dirty.religion = true;"), '默认行为保持不变');
});
