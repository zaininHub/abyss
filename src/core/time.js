// 时间常数单一真源——「一天」在所有章节驻留/进度判定里必须是同一个数。
// 四个潮汐相位各 150 秒，完整轮转恰为 10 分钟（一个游戏日）。
export const MS_PER_SEC = 1000;
export const SEC_PER_DAY = 10 * 60;
export const MS_PER_DAY = MS_PER_SEC * SEC_PER_DAY; // 600000；1 小时 = 6 天，300 天 = 1 年
// v4.8.14：现实秒 → 游戏秒的换算（1 游戏天 = 86400 游戏秒）。任务时长、陪伴计时等多处共用，避免各写一份。
export const GAME_SEC_PER_REAL = 86400 / SEC_PER_DAY;
// v4.4.0 P2 游戏天化：1 游戏天 = 24 游戏时 = 600s → 1 游戏时 = 25s 真实（状态机/节拍统一口径）
//   （拍板 17 定稿游戏年=365 潮汐天后，time.js 旧注释「300 天=1 年」仅作历史口径存档，新代码以 FAITH 常量为准）
export const SEC_PER_GAMEHOUR = SEC_PER_DAY / 24;

/** 从绝对时间戳距今过了多少天（非法/未来时间按 0）。 */
export function daysSince(ts, now = Date.now()) {
  if (!(ts > 0)) return 0;
  return Math.max(0, (now - ts) / MS_PER_DAY);
}

/**
 * 5.3 游戏时钟：只在主循环运行时累加（暂停/离线冻结）。
 * 旧档没有 gameMs 时回落到现实时间，保证旧计时字段仍可继续比较。
 */
export function gameNow(s) {
  const v = Number(s && s.gameMs);
  return Number.isFinite(v) && v > 0 ? v : Date.now();
}
