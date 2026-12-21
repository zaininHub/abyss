// v5.2.2：CH 子资源健康度判定的纯 Node 单测（不依赖浏览器）。
// 锁住四类口径：真溢出 / 设计性满仓 / 玩法未启动 / 有产出没出口，以及晋升清零后的累计差分。
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateResourceHealth, OVERFLOW_WASTE_DAYS } from './chapters/resource-health.mjs';

const CAPS = { ep: 2000, rp: 2500, pt: 1000, dm: 1000, faith: 100 };

function makeDaily(n = 60, mutate = () => ({})) {
  return Array.from({ length: n }, (_, i) => {
    const d = {
      day: i + 1, buys: 10 + i * 2,
      res: { ep: 300, rp: 0, pt: 0, dm: 0, faith: 0 },
      resCap: { ...CAPS },
      gain: {}, spent: {}, discovered: { ep: true },
      subPlay: { tech: 1 },
    };
    Object.assign(d, mutate(i, d));
    return d;
  });
}

test('H1 正常游玩：EP 有余额、章节内持续购买 → 健康', () => {
  const h = evaluateResourceHealth({ daily: makeDaily() });
  assert.equal(h.ok, true, h.issues.join(' / '));
  assert.equal(h.issues.length, 0);
  assert.ok(h.buyDelta > 0);
});

test('H2 真溢出：贴顶期间仍持续进账（产出被上限截断）→ 判溢出', () => {
  const daily = makeDaily(60, (i, d) => ({
    res: { ...d.res, dm: CAPS.dm },
    gain: { dm: i * 5 },
  }));
  const h = evaluateResourceHealth({ daily });
  assert.equal(h.ok, false);
  assert.ok(h.issues.some(s => /DM 贴顶仍进账/.test(s)), h.issues.join(' / '));
  assert.ok(h.resources.dm.wasteDays >= OVERFLOW_WASTE_DAYS);
});

test('满仓时消耗后补齐，或从 998 补到 1000，不是资源浪费', () => {
  const daily = makeDaily(60, (i, d) => ({
    res: { ...d.res, dm: i % 2 ? 1000 : 998 },
    gain: { dm: i * 2 + (i % 2 ? 2 : 0) }, spent: { dm: i * 2 },
  }));
  assert.equal(evaluateResourceHealth({ daily }).resources.dm.wasteDays, 0);
  daily.forEach((d, i) => { d.gain.dm += i; });
  assert.equal(evaluateResourceHealth({ daily }).ok, false, '多出的入账仍判为浪费');
});

test('H3 设计性满仓：FP 唤醒灌满后停产（贴顶但无进账）→ 不判溢出', () => {
  const daily = makeDaily(60, (i, d) => ({
    res: { ...d.res, faith: CAPS.faith },
    gain: { fp: 100 }, // 唤醒时的一次性灌满，之后不再变化
    discovered: { ...d.discovered, faith: true },
  }));
  const h = evaluateResourceHealth({ daily });
  assert.equal(h.resources.faith.wasteDays, 0);
  assert.equal(h.resources.faith.gainDelta, 0, '累计增量按正向差分，常量不算产出');
  assert.equal(h.ok, true, h.issues.join(' / '));
});

test('H4 玩法未启动：PT 锚点已点亮但本章零产出 → 不判不足', () => {
  const daily = makeDaily(60, (i, d) => ({ discovered: { ...d.discovered, pt: true } }));
  const h = evaluateResourceHealth({ daily });
  assert.equal(h.resources.pt.gainDelta, 0);
  assert.equal(h.ok, true, h.issues.join(' / '));
});

test('H5 断供：RP 有产出记录却整章零余额、零消耗 → 判供给没进玩法', () => {
  const daily = makeDaily(60, (i, d) => ({ gain: { rp: i * 3 } }));
  const h = evaluateResourceHealth({ daily });
  assert.equal(h.ok, false);
  assert.ok(h.issues.some(s => /RP 有产出却整章零余额、零消耗/.test(s)), h.issues.join(' / '));
});

test('H8 渐进披露：DM 产出了但攒着没花、形成了可用余额 → 不误判整章', () => {
  const daily = makeDaily(60, (i, d) => ({ gain: { dm: i * 2 }, res: { ...d.res, dm: 50 } }));
  const h = evaluateResourceHealth({ daily });
  assert.equal(h.resources.dm.usable, true);
  assert.equal(h.resources.dm.wasteDays, 0);
  assert.equal(h.ok, true, h.issues.join(' / '));
});

test('H6 有产出且有消耗：晋升清零造成的负跳不计入累计，判定仍健康', () => {
  const daily = makeDaily(60, (i, d) => ({
    gain: { pt: i < 30 ? i * 4 : (i - 30) * 4 },
    spent: { pt: i < 30 ? i * 4 : (i - 30) * 4 },
    res: { ...d.res, pt: 20 },
  }));
  const h = evaluateResourceHealth({ daily });
  assert.ok(h.resources.pt.gainDelta > 0);
  assert.ok(h.resources.pt.spentDelta > 0);
  assert.equal(h.ok, true, h.issues.join(' / '));
});

test('H7 采样不足 / 页面异常都会让健康度失败', () => {
  assert.equal(evaluateResourceHealth({ daily: makeDaily(3) }).ok, false);
  const h = evaluateResourceHealth({ daily: makeDaily(), pageErrors: 2 });
  assert.equal(h.ok, false);
  assert.ok(h.issues.some(s => /页面脚本错误/.test(s)));
});
