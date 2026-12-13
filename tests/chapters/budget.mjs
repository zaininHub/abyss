// 分章节测试体系 · 章节预算表（v5.2.0 重做，替代 v4.2.6 旧口径）
//
// 每章声明「跑完本章（第 N 章开局 → 第 N+1 章内完成晋升）后的预期携带」：
//   - minPrestige：章内至少完成的晋升次数增量（判定用）
//   - es / pp：跨局资源「增量区间」（判定只锁下界，上界仅做观察标记）
//   - rp：只判「跨局资源不回退」（rp 在章内常被消费/清零，绝对值不可比）
//   - maxDays：单章模拟天上限（超时判「预算不可达」FAIL，输出瓶颈资源曲线）
//   - carry：本章「预计晋升携带到下一章的输入」校准起点（用户口径：把预计晋升携带到下个
//     章节的资源作为输入）。链式跑用真实快照；独立跑（--from N）时若真实快照低于 carry
//     下限则垫高到 carry（模拟「上一章已按预算完成晋升」），高于则用真实值。垫高只是
//     起点补齐——驻留天数与晋升节奏照常真实跑，时间门控不绕过。
//
// v5.2.0 为什么整表重做（CH 18 章并发实测，报告见 tests/chapters/reports/）：
//   ① 旧表是 v4.2.6 口径——maxDays 按「旧 5 天/章」节奏外推（ch5~18 一律 420~975），与 5.3
//      真实晋升周期（每章 500~1000 游戏天，晋升周期 20~50 天/次）差 2~3 倍，导致结构性超时；
//   ② es/pp 下界 [1,5000] 是按「每次晋升都发 ES/PP」假设写的，实测 ch1~ch12 的 ppDelta 常为 0
//      （PP 有章节配额 rewardCaps），esGain = floor(sqrt(runEarned/2e7)) 在低章直接为 0
//      → 「ppDelta=0 < 1」把正常的晋升节奏误报成数值异常；
//   ③ 本章预算天数（chapterRhythm.budgetDays）与 maxDays 从未对齐，四闸核算（cpsSoftCap）
//      与超时判据两套口径。
//
// 新口径：
//   maxDays = max(实测耗时 × 1.5, budgetDays × 2)，取整到 10；ch1 额外给到 200（单跑时
//   推进后 45 天宽限窗会撞到边界，实测收尾 D170）。
//   es / pp 下界固定 0（晋升奖励存在配额与取整断点，不作为 FAIL 依据），上界按实测 ×3 留观察。
//   minPrestige 保持 1（「推进 + 章内至少再晋升一次」是完成判据，与进度条无关）。
//
// v5.2.6（用户 12-12 章长校准）：目标带改 360~384 游戏天，ch1~5 的 maxDays 一律 560
//   （= 目标 372 × 1.5），旧值 200/1300/1500/1350 是按「长章实测」外推的，已作废——超时上限
//   不应跟着错误基线一起膨胀，否则 FAIL 章白跑一倍墙钟时间。
//
// 实测基线（2026-12-11，5 并发，单章墙钟 33~680s；v5.2.6 前的旧口径，仅供追溯）：
//   ch1 D58 推进/D103 收尾 · ch2 385 天 · ch3 860 · ch4 975 · ch5 890 · ch6 770 · ch7 555 ·
//   ch8 495 · ch9 530 · ch10 495 · ch11 495 · ch12 525 · ch13 565 · ch14 540 · ch15~17 57 ·
//   ch18 555。ch15~17 的 13 天连跳属「跨周期携带资源加速本章前期」（用户口径，合理）。
export const BUDGET = {
  // 第 1 章：0 晋升起步 → 首升 → pp>=1 推进第 2 章 → 章内二升收尾。
  //   实测（修好自动玩家的深渊链后）：D58 推进 / D103 收尾；单跑 D125 推进 / D170 收尾。
  //   budgetDays 180 → 取 200 而不是 360：推进后的 45 天宽限窗才是耗时来源，360 会让 FAIL 章
  //   白跑一倍时间（18 章 5 并发的墙钟成本由最长章决定）。
  1: { minPrestige: 1, es: [0, 200], pp: [0, 40], rp: [0, 200], maxDays: 560,
    carry: { prestige: 0, es: 0, prestigePoints: 0 } },
  // 第 2 章：pets featured（引出玩法章）。进章 prestige≈1（carry 链保底 2）。
  //   实测 385 天未推进（旧玩家不孵兽、body 目标不可达）→ v5.2.0 已下调 epTarget 1.55e7→1.2e7、
  //   孵化换汇按章折算（hatchCfgFor，ch2 = 111 EP/s / 2222 EP/PT，整箱 PT 成本 ≈ 目标 18%）。
  2: { minPrestige: 1, es: [0, 200], pp: [0, 40], rp: [0, 400], maxDays: 580,
    carry: { prestige: 2, es: 32, prestigePoints: 2 } },
  // 第 3 章：religion featured（信仰唤醒）。实测 860 天，legacy 职守 faith 门槛即时满足。
  3: { minPrestige: 1, es: [0, 200], pp: [0, 40], rp: [0, 400], maxDays: 560,
    carry: { prestige: 8, es: 320, prestigePoints: 8 } },
  // 第 4 章：star featured（月球首航）。实测 975 天（远征/载具起步慢）。
  4: { minPrestige: 1, es: [0, 200], pp: [0, 40], rp: [0, 400], maxDays: 560,
    carry: { prestige: 10, es: 120, prestigePoints: 10 } },
  // 第 5 章：star featured（星际征召）。实测 890 天。
  5: { minPrestige: 1, es: [0, 200], pp: [0, 40], rp: [0, 400], maxDays: 560,
    carry: { prestige: 17, es: 900, prestigePoints: 17 } },
  // 第 6 章：religion featured（首座圣所满级）。实测 770 天。
  6: { minPrestige: 1, es: [0, 500], pp: [0, 500], rp: [0, 5000], maxDays: 1200,
    carry: { prestige: 22, es: 1300, prestigePoints: 22 } },
  // 第 7 章：mirror featured（第一份契约）——rush 章（budget.rush → run-range 传大 gap
  //   快速晋升）。实测 555 天；战功职守已改「累计入账」口径（余额口径会被战争科技消费打回 0）。
  7: { minPrestige: 1, es: [0, 500], pp: [0, 500], rp: [0, 5000], maxDays: 850, rush: true,
    carry: { prestige: 26, es: 1800, prestigePoints: 26 } },
  // 第 8 章：star featured（击退帝国反攻）。实测 495 天。
  8: { minPrestige: 1, es: [0, 500], pp: [0, 500], rp: [0, 5000], maxDays: 750,
    carry: { prestige: 41, es: 3200, prestigePoints: 41 } },
  // 第 9 章：religion featured（遗物布道）。实测 530 天；epTarget 6e11→1.2e10（实测 2.18e10）。
  9: { minPrestige: 1, es: [0, 500], pp: [0, 500], rp: [0, 5000], maxDays: 800,
    carry: { prestige: 52, es: 4600, prestigePoints: 52 } },
  // 第 10 章：mirror featured（坐上一席）。实测 495 天；epTarget 1.2e12→1.5e10。
  10: { minPrestige: 1, es: [0, 500], pp: [0, 500], rp: [0, 5000], maxDays: 750,
    carry: { prestige: 58, es: 5700, prestigePoints: 58 } },
  // 第 11 章：delve featured（首轮深潜）。实测 495 天；epTarget 2.5e12→1.6e10。
  11: { minPrestige: 1, es: [0, 500], pp: [0, 500], rp: [0, 5000], maxDays: 750,
    carry: { prestige: 64, es: 6900, prestigePoints: 64 } },
  // 第 12 章：star featured（第一个殖民地）。实测 525 天；epTarget 5e12→4e10。
  12: { minPrestige: 1, es: [0, 500], pp: [0, 500], rp: [0, 5000], maxDays: 800,
    carry: { prestige: 70, es: 8100, prestigePoints: 70 } },
  // 第 13 章：legacy（5.3 未排期）。实测 565 天；legacy body 目标 4e19→5e10。
  13: { minPrestige: 1, es: [0, 500], pp: [0, 500], rp: [0, 5000], maxDays: 850, rush: true,
    carry: { prestige: 76, es: 9500, prestigePoints: 76 } },
  // 第 14 章：legacy。实测 540 天；legacy body 目标 1.5e20→9e10。
  14: { minPrestige: 1, es: [0, 500], pp: [0, 500], rp: [0, 5000], maxDays: 850, rush: true,
    carry: { prestige: 130, es: 11500, prestigePoints: 130 } },
  // 第 15~17 章：faith/carry 直通（跨周期携带资源加速本章前期——用户 2026-12-11 口径：合理）。
  //   实测 57/57/58 天，13 天连跳三章是「faith 满仓 + carry 锚点 260」的自然产物，不是假绿。
  15: { minPrestige: 1, es: [0, 5000], pp: [0, 500], rp: [0, 5000], maxDays: 150,
    carry: { prestige: 260, es: 20000, prestigePoints: 260 } },
  16: { minPrestige: 1, es: [0, 5000], pp: [0, 500], rp: [0, 5000], maxDays: 150,
    carry: { prestige: 270, es: 100000, prestigePoints: 270 } },
  17: { minPrestige: 1, es: [0, 5000], pp: [0, 500], rp: [0, 5000], maxDays: 150,
    carry: { prestige: 290, es: 112000, prestigePoints: 290 } },
  // 第 18 章：终章收尾（封 8 道裂隙 + 章内晋升链）。实测 555 天；legacy body 1e21→8e12。
  18: { minPrestige: 1, es: [0, 5000], pp: [0, 500], rp: [0, 5000], maxDays: 850,
    carry: { prestige: 310, es: 124000, prestigePoints: 310 } },
};

/** 主线章节数（1~18），番外不入体系。 */
export const MAIN_CHAPTERS = 18;

/** 预算表条目完整性自检（单测护栏也调用）。 */
export function budgetIntegrity() {
  const missing = [];
  for (let n = 1; n <= MAIN_CHAPTERS; n++) {
    const b = BUDGET[n];
    if (!b) { missing.push(n); continue; }
    if (!(b.minPrestige >= 1)) missing.push(n);
    if (!Array.isArray(b.es) || b.es.length !== 2 || !(b.es[0] <= b.es[1])) missing.push(n);
    if (!(b.maxDays >= 1)) missing.push(n);
    if (!b.carry || !(b.carry.prestige >= 0)) missing.push(n);
  }
  return { ok: missing.length === 0, missing };
}

/**
 * carry 链自洽：第 N+1 章的输入起点 = 第 N 章输入起点 + minPrestige（保底链）。
 * 独立跑第 N 章时，垫高目标读 BUDGET[N].carry；链式跑时 carry.prestige 仅作下界参考。
 */
export function carryChainIntegrity() {
  const bad = [];
  let acc = 0;
  for (let n = 1; n <= MAIN_CHAPTERS; n++) {
    const c = BUDGET[n] && BUDGET[n].carry;
    if (!c) continue;
    if (c.prestige < acc - 1) bad.push(`ch${n}.carry.prestige=${c.prestige} < 保底链 ${acc}`);
    acc = Math.max(acc, c.prestige) + (BUDGET[n] ? BUDGET[n].minPrestige : 0);
  }
  return { ok: bad.length === 0, bad };
}
