// 分章节测试体系 · 共享引导层（v4.2.6 反馈②，从 tests/v3110-30day-browser.mjs 抽取）
//
// 职责：浏览器启动参数统一、页面创建、存档种子注入、Date.now 时间虚拟化、
//       setInterval 拦截与游戏帧驱动准备（__vt / __simT / __tick 三件套）。
//       v3110 30 天推演与分章节推演共用本模块；抽取后 v3110 行为零变化。
//
// 时序约定（与 v3110 原 boot() 逐字一致）：
//   1. prepPage()        —— newPage / viewport / pageerror 监听 / evaluateOnNewDocument 注入
//                           （种子写入 localStorage + Date.now 虚拟化 + setInterval 拦截）；
//   2. （可选）调用方继续 page.evaluateOnNewDocument(...) 注册推演侧专用文档期初始化；
//   3. gotoAndSettle()   —— 真正加载 dist/index.html，sleep(1400) 等启动帧，
//                           清掉页面自身 setInterval，初始化 __simT；
//   4. （可选）调用方继续 page.evaluate(...) 注入推演侧专用运行时（如 __runBatch）。
//
// 用法（分章节推演，见 run-range.mjs）：
//   const browser = await launchBrowser();
//   const { page, errs } = await prepPage(browser, { save: seedFromSnapshot(snap) });
//   await gotoAndSettle(page);
//   await page.evaluate(chapterPlayerInit);
import puppeteer from 'puppeteer-core';
import { chromePath } from '../_chrome.mjs'; // Chrome 路径单一真源（跨平台 + CHROME_PATH 显式覆盖）

// v4.4.0 时间基座修正：v4.2.1 起 src/core/time.js 把「一个游戏日」统一为 600s（10 分钟），
//   但本装置仍沿用 v3.6.0 的 86400000ms/日（24h）→ 8640 tick/日，导致每个「模拟日」
//   实际推进 144 个游戏日：chapters.js 的 minDays（5~25 天）被一个批次瞬间跨过，
//   「真实天数」报告全部失真（ch3 实测 1 批就从第 3 章跳进第 4 章，25 天驻留形同虚设）。
//   现按 time.js 真源改为 60 tick/日（60 × 10s = 600s = 1 游戏日）；玩家侧所有
//   「多少 tick 算一天」的常量同步除以 144，保持每游戏日的决策/晋升节拍与旧装置一致。
export const TICKS_PER_DAY = 60; // 600s / 10s（每 tick 10 游戏秒，1 游戏日 = 10 分钟）
export const sleep = ms => new Promise(r => setTimeout(r, ms));
// dist 路径基于本模块文件定位（对 process.cwd 不敏感——后台任务/异目录调用不会 ENOENT）
import { fileURLToPath } from 'node:url';
const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const gameUrl = () => 'file://' + REPO_ROOT + 'dist/index.html';

/** 统一浏览器启动参数（headless + 无沙箱，与 v3110 launch 逐字一致）。 */
export async function launchBrowser() {
  return puppeteer.launch({
    executablePath: chromePath(),
    headless: 'new',
    // v4.3.23：Chrome 新版对 file:// 下 ES module 的 CORS 严格化——共享启动层补
    //   --allow-file-access-from-files（与 v4314-4323 专项脚本、v3129-playthrough 同口径），
    //   否则 dist/index.html 加载后 window.__qa 等模块钩子全部 undefined。
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--no-first-run', '--no-zygote', '--allow-file-access-from-files'],
  });
}

/**
 * 基础种子：第 1 章新档。字段与 v3110 原 mkSave() 完全一致（v3.11.2 起解锁 ai_core，
 * 让推演真实覆盖 AI 自动化；助手余额从 0 开始，靠产品真实入口扩编，不伪造进度）。
 * overrides 供分章节推演合并跨局快照（seedFromSnapshot）或调整 storyline。
 */
export function baseSeed(overrides = {}) {
  return JSON.stringify({
    _version: 6, chapter: '1', storyline: 'default', ep: 0, rp: 0, es: 0, dm: 0, pt: 0,
    upgrades: {}, buildings: {}, tech: { ai_core: true }, cultists: [], faith: 0,
    religion: null, prestige: 0, prestigePoints: 0, _rpOverflowSeen: false,
    resDiscovered: { ep: true, cps: true, run: true, tide: true },
    lastSeen: Date.now(), startTime: Date.now(),
    ...overrides,
  });
}

/**
 * 页面准备（goto 之前）：种子注入 + 时间虚拟化 + setInterval 拦截。
 * 返回 { page, errs }；之后仍可继续注册 evaluateOnNewDocument，最后调 gotoAndSettle()。
 */
export async function prepPage(browser, { save, vt = 0, seed = 0x9E3779B9 }) {
  const page = await browser.newPage();
  page.setDefaultTimeout(300000);
  await page.setViewport({ width: 1600, height: 1000 });
  const errs = [];
  const dialogs = [];
  page.on('pageerror', e => errs.push(String(e).slice(0, 300)));
  // v5.2.10（12-13 ch6 实锤致命）：产品在「分宗」等不可逆二选一处用 window.confirm 二次确认
  //   （religions.js:1105 `window.confirm(ask)`）。自动化玩家没有 dialog 处理器时，页面 JS 线程
  //   会被 confirm 直接阻塞 → 后续任何 page.evaluate 都超时（实测 30 tick 卡到 ProtocolError
  //   180s，整章跑不动/只能靠超时中断）。真人遇到这个 confirm 是点「确定」的（分宗是本章主线
  //   唯一入口），所以这里统一 accept，并把文本记进 dialogs 供报告核对「到底确认了什么」。
  page.on('dialog', async d => {
    try {
      dialogs.push(d.message().slice(0, 120));
      await d.accept();
    } catch (e) { /* 对话框已消失则忽略 */ }
  });
  // v4.3.1 反馈①：vt 可选——章内分段续跑时恢复虚拟时间偏移（Date.now 虚拟化须与落盘点连续，
  //   否则 chapterEnteredAt/裂隙计时等绝对时间戳错位）。默认 0 与旧调用逐字一致。
  await page.evaluateOnNewDocument(({ raw, vt: vt0, seed: seed0 }) => {
    // v4.4.7：Math.random 固定种子（mulberry32）。不固定时同一章重跑会因暴击/潮汐/事件
    //   抽签不同而漂移 ±40 游戏天（ch2 实测 282/298/321/超 400 天四种结果），
    //   无法判断「数值是否真的达标」。固定后同种子可复现，便于回归对比。
    let _rs = (seed0 >>> 0) || 1;
    Math.random = () => {
      _rs = (_rs + 0x6D2B79F5) | 0;
      let t = Math.imul(_rs ^ (_rs >>> 15), 1 | _rs);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    localStorage.setItem('abyss_idle_v2', raw);
    window.__rawSaveHasResonance = raw.includes('"resonance"');
    window.__vt = vt0;
    // v4.5.1 决定性时钟：不能写成「真实时钟 + 偏移」——真实时钟在两次 page.evaluate 之间仍在走，
    //   游戏里的到期/冷却比较会随机器负载跨过不同边界，同一份代码跑 ch3 就会出现 199 天 /
    //   480 天不推进两种结果（实测）。改为冻结基准 + 纯虚拟偏移：时间只随 __vt 前进。
    const baseNow = Date.now();
    Date.now = () => baseNow + window.__vt;

    // v4.4.7：performance.now 也必须吃同一份虚拟偏移。原来只虚拟化 Date.now，而主循环
    //   tick(performance.now()) 用真实时钟 → 两个时钟在推演中漂移（Date.now 只随 __vt 走、
    //   performance 随真实耗时走），所有「buff 到期 / 冷却 / 计时器」比较都随机器负载变化：
    //   同一章的 5 并发重跑会得到 D217 与「400 天不推进」两种结果。两钟加同一偏移后，
    //   其相互间固定差值恢复成与线上一致，推演才可重复。
    const basePerf = performance.now();
    performance.now = () => basePerf + window.__vt;
    window.__timerIds = [];
    const origSI = window.setInterval.bind(window);
    window.setInterval = (fn, ms, ...a) => { const id = origSI(fn, ms, ...a); window.__timerIds.push(id); return id; };
  }, { raw: save, vt, seed });
  return { page, errs, dialogs };
}

/** 加载游戏并完成帧驱动准备：清页面自身 interval、初始化 __simT（与 v3110 原逻辑一致）。 */
export async function gotoAndSettle(page) {
  await page.goto(gameUrl(), { waitUntil: 'load' });
  // v4.4.7：固定 sleep(1400) 在 5 并发下不够——机器忙时模块还没挂到 window.__qa，
  //   开局几十天的点击/购买全部落空（ch2 因此重跑会从 296 天变成「400 天不推进」）。
  //   改为等就绪信号（__qa.sim + S 都在），再补一小段让首帧渲染/归档完成。
  await page.waitForFunction(
    () => !!(window.__qa && window.__qa.sim && window.S && window.__qa.sim.render),
    { timeout: 60000, polling: 100 },
  );
  await sleep(250);
  await page.evaluate(() => {
    (window.__timerIds || []).forEach(id => clearInterval(id));
    // v4.5.1 并发确定性：游戏主循环是 setInterval(()=>tick(performance.now()),100)，另有若干
    //   运行期自建的 interval/timeout 与 rAF。只清一次 __timerIds 不够——后续新建的定时器会在
    //   page.evaluate 间隙继续按虚拟钟 tick，等于和 __runBatch 双重推进，结果随机器负载漂移
    //   （同一份代码跑 ch3 曾出现 199 天 / 480 天不推进两种结果）。这里把页面自驱整体切断，
    //   推演只由 __runBatch 驱动；UI 由 bot 显式 sim.render() 刷新。
    window.setInterval = () => 0;
    window.setTimeout = () => 0;
    window.requestAnimationFrame = () => 0;
    window.cancelAnimationFrame = () => {};
    for (let i = 1; i < 200000; i++) { clearTimeout(i); clearInterval(i); }
    window.__simT = performance.now() + 1000;
  });
  return page;
}
