#!/usr/bin/env node
// v4.4.0 · 并行分章测试入口
//
// 背景：run-range.mjs 是「顺序链式」跑法（ch1→ch5 共享一个浏览器，后一章吃前一章快照），
//   单章 ~10 分钟、5 章串行 ~1 小时。用户要求「并行 ch 测试」，且 v2.8.0 是较大幅度改动，
//   需要尽快拿到 1~5 章的数值/节奏/可玩性报告。
//
// 语义：每个子进程独立跑一章（独立 Chrome、独立存档），种子 = budget.carry（= 上一章保底晋升
//   后的跨局资产），与 run-range.mjs 单章独立跑完全一致；因此各章报告可横向对比，
//   但不是「链式真值」——链式验收仍用 `run-range.mjs --from 1 --to 5`。
//
// 用法：
//   node tests/chapters/run-parallel.mjs                 # 1~5 章，5 并发
//   node tests/chapters/run-parallel.mjs --from 1 --to 3 --concurrency 3
//   node tests/chapters/run-parallel.mjs --day-end 5     # 每章只跑 5 天（冒烟，透传给子进程）
//
// 产物：每章 tests/chapters/reports/ch{N}-report.json（子进程写）
//       tests/chapters/reports/ch{N}-console.log（子进程输出）
//       tests/chapters/reports/parallel-summary.json（本脚本汇总）
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, mkdirSync, createWriteStream } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const REPORTS = path.join(REPO_ROOT, 'tests/chapters/reports');
const RUNNER = path.join(REPO_ROOT, 'tests/chapters/run-range.mjs');

const argv = process.argv.slice(2);
function takeNum(flag, def) {
  const i = argv.indexOf(flag);
  if (i < 0) return def;
  const v = parseInt(argv[i + 1], 10);
  if (Number.isFinite(v)) { argv.splice(i, 2); return v; }
  argv.splice(i, 1);
  return def;
}
const FROM = takeNum('--from', 1);
const TO = takeNum('--to', 5);
const CONCURRENCY = Math.max(1, takeNum('--concurrency', 5));
// 其余参数原样透传给子进程（--day-start/--day-end/--seg-per 等）
const PASSTHROUGH = argv.slice();

mkdirSync(REPORTS, { recursive: true });

const chapters = [];
for (let n = FROM; n <= TO; n++) chapters.push(n);
if (!chapters.length) { console.error('没有可跑章节'); process.exit(2); }

console.log(`=== 并行分章测试：ch${FROM}~ch${TO}（并发 ${CONCURRENCY}） ===`);
console.log(`    每章独立进程 / 独立 Chrome；种子 = budget.carry（= 上一章保底晋升后的跨局资产）`);
if (PASSTHROUGH.length) console.log(`    透传参数：${PASSTHROUGH.join(' ')}`);

const startedAt = Date.now();
const results = [];
let cursor = 0;
let active = 0;

function runOne(n) {
  return new Promise(resolve => {
    const t0 = Date.now();
    const logPath = path.join(REPORTS, `ch${n}-console.log`);
    const out = createWriteStream(logPath, { flags: 'w' });
    const child = spawn(process.execPath,
      [RUNNER, '--from', String(n), '--to', String(n), ...PASSTHROUGH],
      { cwd: REPO_ROOT, env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });

    let tail = '';
    const onData = (buf) => {
      const s = buf.toString();
      out.write(s);
      tail = (tail + s).slice(-4000);
      // 带章号前缀刷到父进程，便于人肉盯进度；整段日志仍落盘
      for (const line of s.split('\n')) if (line.trim()) console.log(`[ch${n}] ${line}`);
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('error', err => { out.end(); resolve({ n, ok: false, error: err.message, elapsedSec: 0 }); });
    child.on('close', code => {
      out.end();
      const elapsedSec = +((Date.now() - t0) / 1000).toFixed(1);
      const reportPath = path.join(REPORTS, `ch${n}-report.json`);
      let report = null;
      if (existsSync(reportPath)) {
        try { report = JSON.parse(readFileSync(reportPath, 'utf8')); } catch { /* 忽略 */ }
      }
      // SEGMENT（--day-end 冒烟）不算失败；无报告且 exit!=0 才算失败
      // v4.6.21：子进程非 0 一律 FAIL——否则子进程崩溃时旧报告会被误读成 PASS（本轮踩过）。
      const verdict = (code !== 0) ? 'FAIL' : (report ? report.verdict : 'SEGMENT');
      resolve({
        n, verdict, exitCode: code, elapsedSec,
        daysUsed: report ? report.daysUsed : null,
        advancedDay: report ? report.advancedDay : null,
        deviations: report ? report.deviations : [],
        metrics: report ? report.metrics : null,
        logPath, tail: code === 0 ? undefined : tail,
      });
    });
  });
}

let done = 0;
await new Promise(resolve => {
  const pump = () => {
    while (active < CONCURRENCY && cursor < chapters.length) {
      const n = chapters[cursor++];
      active++;
      runOne(n).then(r => {
        active--; done++;
        results.push(r);
        console.log(`\n--- ch${n} 完成：${r.verdict}（${r.elapsedSec}s，${done}/${chapters.length}） ---`);
        if (r.metrics) {
          const m = r.metrics;
          console.log(`      节奏 ${m.pacing.gameDays} 游戏天 ≈ ${m.pacing.realHours}h · 6h/天→${m.pacing.realDays.light6} 现实天 · 8h/天→${m.pacing.realDays.heavy8} 现实天（${m.pacing.pacing}）`);
          console.log(`      覆盖 ${m.coverage.covered.join('/') || '—'}${m.coverage.missing.length ? ` · 缺 ${m.coverage.missing.join('/')}` : ''} · 故事线 ${m.storyline.ok ? 'OK' : 'WARN'}`);
        }
        if (r.verdict === 'FAIL') console.log(`      偏差：${(r.deviations || []).slice(0, 3).join(' / ')}`);
        pump();
      });
    }
    if (active === 0 && cursor >= chapters.length) resolve();
  };
  pump();
});

const elapsedSec = +((Date.now() - startedAt) / 1000).toFixed(1);
results.sort((a, b) => a.n - b.n);
const fails = results.filter(r => r.verdict === 'FAIL');

console.log(`\n=== 并行汇总（${elapsedSec}s 墙钟） ===`);
for (const r of results) {
  const mark = r.verdict === 'PASS' ? '✓' : r.verdict === 'SEGMENT' ? '→' : '✗';
  const m = r.metrics;
  // 节奏用 pacing.gameDays（= advancedDay，不含 45 天宽限）；天数说明附在括号里，避免误读。
  console.log(`  ${mark} ch${String(r.n).padStart(2)}  ${r.verdict}`
    + (m ? `  节奏 ${m.pacing.gameDays} 天 · ≈${m.pacing.realDays.light6}~${m.pacing.realDays.heavy8} 现实天(6~8h/天)`
      : (r.daysUsed != null ? `  ${r.daysUsed} 游戏天` : ''))
    + (r.noReprestige ? ' · 推进后未再晋升' : '')
    + (m ? `  覆盖 ${m.coverage.covered.length}/${m.coverage.required.length}` : '')
    + `  [${r.elapsedSec}s]`);
  if (r.verdict === 'FAIL') console.log(`       ${(r.deviations || []).join(' / ')}`);
}

const summary = {
  generatedAt: new Date().toISOString(),
  range: [FROM, TO], concurrency: CONCURRENCY, passthrough: PASSTHROUGH,
  wallClockSec: elapsedSec, results,
  verdict: fails.length === 0 ? 'PASS' : 'FAIL',
};
writeFileSync(path.join(REPORTS, 'parallel-summary.json'), JSON.stringify(summary, null, 2));
console.log(`\n汇总已写入 tests/chapters/reports/parallel-summary.json`);
process.exit(fails.length === 0 ? 0 : 1);
