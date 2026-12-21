// 子玩法专项推演入口（v5.2.7，用户 12-12：「做 ch 自动玩家的子玩家，专门测试各个子玩法」）
//
// 与 run-range.mjs 的区别：
//   run-range 判「这一章能不能在目标天数内走完」（章长/晋升/职守）；
//   本脚本判「这一章里的六个玩法有没有被真的玩到、有没有资源膨胀或断供」——
//   主玩家照常运行（保证 EP 产能与晋升），额外挂一个子玩家（_subplayer.mjs）逐 tick 点各玩法的真实按钮。
//
// 用法：
//   node tests/chapters/subplayer-run.mjs --from 4 --to 4 --days 200            # 第 4 章跑 200 游戏天
//   node tests/chapters/subplayer-run.mjs --from 4 --to 9 --games pets,star     # 只驱动指定玩法
//   node tests/chapters/subplayer-run.mjs --from 7 --to 7 --days 120 --fresh    # 不接上一章快照，从该章冷启
//
// 产物：tests/chapters/reports/sub-<game>-ch<N>-report.json（gitignore，不进仓库）
import { writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import { launchBrowser, prepPage, gotoAndSettle, TICKS_PER_DAY } from './_boot.mjs';
import { playerInit } from './_player.mjs';
import { subPlayerInit } from './_subplayer.mjs';
import { seedFromSnapshot } from './_snapshot.mjs';
import { CHAPTERS } from '../../src/data/chapters.js';

const args = process.argv.slice(2);
const argOf = (name, def) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? Number(args[i + 1]) : def; };
const FROM = argOf('--from', 4);
const TO = argOf('--to', FROM);
const DAYS = argOf('--days', 200);
const GAMES = (() => {
  const i = args.indexOf('--games');
  return i >= 0 && args[i + 1] ? String(args[i + 1]).split(',').map(s => s.trim()).filter(Boolean) : null;
})();
const FRESH = args.includes('--fresh');

const REPORTS = 'tests/chapters/reports';
const OUT = (game, n) => `${REPORTS}/sub-${game}-ch${n}-report.json`;

/** 读取上一章的终态快照作为本章种子（链式语义，与 run-range 的 --resume 一致）。 */
function prevSnap(n) {
  if (FRESH || n <= 1) return null;
  const p = `${REPORTS}/ch${n - 1}-report.json`;
  if (!existsSync(p)) return null;
  try { return JSON.parse(readFileSync(p, 'utf8')).actual || null; } catch { return null; }
}

const fmt = (v) => !Number.isFinite(Number(v)) ? '-'
  : Math.abs(v) >= 1e6 ? Number(v).toExponential(2) : String(Math.round(v * 100) / 100);

console.log(`\n=== 子玩法专项推演：第 ${FROM}~${TO} 章 × ${DAYS} 游戏天 ===`);
console.log(`玩法：${(GAMES || ['all']).join(', ')}${FRESH ? '（冷启，不接上一章快照）' : ''}\n`);

const browser = await launchBrowser();
const results = [];
try {
  for (let n = FROM; n <= TO; n++) {
    const snap = prevSnap(n);
    // 注意：seedFromSnapshot 返回的已经是 JSON 字符串（与 run-range 同口径），不能再 stringify 一次，
    //   否则 localStorage 里存成「带引号的字符串」，load 解析失败回落默认档 → 永远从第 1 章开局。
    const seed = seedFromSnapshot(snap || {}, { chapter: n });
    const { page } = await prepPage(browser, { save: seed, vt: 0, seed: (0x51ED + n * 7919) >>> 0 });
    await gotoAndSettle(page);
    const nextGate = CHAPTERS.find(c => c.id === n + 1) || {};
    await page.evaluate(playerInit, {
      prestigeGapTicks: 20, goalChapter: n + 1, maxDays: 600, holdPrestigeUntilAdvanced: true,
      nextMinDays: typeof nextGate.minDays === 'number' ? nextGate.minDays : 3, label: 'sub-ch' + n,
    });
    await page.evaluate(subPlayerInit, { games: GAMES || undefined, maxPerTick: 3 });

    const rows = [];
    let advancedDay = null;
    const t0 = Date.now();
    for (let d = 1; d <= DAYS; d++) {
      // 每 tick：主玩家跑完整决策骨架（__runBatch(1)），子玩法再点它的按钮。
      const adv = await page.evaluate(({ ticks }) => {
        let advanced = false;
        for (let i = 0; i < ticks; i++) {
          window.__runBatch(1);
          window.__subTick();
        }
        const S = window.S;
        const n = parseInt(String(S.chapter || '1'), 10);
        return { chapter: n, sum: window.__subSummary() };
      }, { ticks: TICKS_PER_DAY });
      const row = { day: d, chapter: adv.chapter, ...adv.sum };
      rows.push(row);
      if (advancedDay === null && adv.chapter >= n + 1) advancedDay = d;
    }
    const elapsed = Math.round((Date.now() - t0) / 1000);
    const last = rows[rows.length - 1] || {};
    const first = rows[0] || {};

    // 每个玩法写出独立报告：动作数 / 计数增长 / 主资源滞留占比 / 是否被门禁挡住
    const games = GAMES || Object.keys(last.counters || {});
    const summary = [];
    for (const g of games) {
      const c0 = first.counters ? first.counters[g] : null;
      const c1 = last.counters ? last.counters[g] : null;
      const st = (last.stats && last.stats[g]) || {};
      const sum = {
        chapter: n, game: g, days: rows.length, advancedDay, elapsedSec: elapsed,
        acts: st.acts || 0, fails: st.fails || 0, noop: st.noop || 0, gated: !!st.gated, per: st.per || {},
        countersFirst: c0, countersLast: c1,
        rows: rows.map(r => ({ day: r.day, chapter: r.chapter, c: r.counters ? r.counters[g] : null, acts: r.stats && r.stats[g] ? r.stats[g].acts : 0 })),
        savedAt: new Date().toISOString(),
      };
      mkdirSync(REPORTS, { recursive: true });
      writeFileSync(OUT(g, n), JSON.stringify(sum, null, 2));
      summary.push(sum);
    }

    console.log(`第 ${n} 章：${rows.length} 天，推进到第 ${last.chapter} 章${advancedDay ? `（D${advancedDay}）` : '（未推进）'}，${elapsed}s`);
    for (const s of summary) {
      const c1 = s.countersLast || {}, c0 = s.countersFirst || {};
      const delta = Object.keys(c1).filter(k => typeof c1[k] === 'number' && typeof c0[k] === 'number')
        .map(k => `${k} ${fmt(c0[k])}→${fmt(c1[k])}`).join(' · ');
      const per = Object.entries(s.per || {}).map(([k, v]) => `${k.replace(/\[data-|\]/g, '')}×${v}`).join(' ');
      console.log(`  ${s.game.padEnd(9)} 动作 ${String(s.acts).padStart(4)} 次（空点 ${s.noop || 0}）${s.gated ? ' [未解锁/未渲染]' : ''} | ${delta}`);
      if (per) console.log(`            命中：${per}`);
    }
    results.push({ n, rows, summary, advancedDay, elapsed });
    await page.close();
  }
} finally {
  await browser.close().catch(() => {});
}

console.log('\n=== 汇总 ===');
for (const r of results) {
  console.log(`ch${r.n}: ${r.rows.length} 天 / 推进 D${r.advancedDay || '-'} / ${r.elapsed}s`);
  for (const s of r.summary) {
    const stall = s.rows.filter(x => x.c && x.c.ptCap && x.c.pt / x.c.ptCap >= 0.98).length
      + s.rows.filter(x => x.c && x.c.dmCap && x.c.dm / x.c.dmCap >= 0.98).length
      + s.rows.filter(x => x.c && x.c.faithCap && x.c.faith / x.c.faithCap >= 0.98).length;
    console.log(`   ${s.game}: 动作 ${s.acts}，主资源贴顶 ${stall} 天`);
  }
}
