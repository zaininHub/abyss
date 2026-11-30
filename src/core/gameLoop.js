// v4.6.11：主循环（tick / 帧上下文 / 模态暂停时钟 / 100ms 定时器）从 main.js 抽出。
// 只负责「时间怎么流」，具体结算在 systems/resourceFlows.js 与 systems/frameSystems.js；
// 所有环境依赖（render / updatePausePreview / 弹框状态）由调用方注入。
export function createGameLoop(deps) {
  const { S, dirty, log, toast, render, updatePausePreview, triggerTentacleTap,
    runFlows, FLOW_PHASES, runSystems, FRAME_PHASES, shiftAbsoluteClocks, isCollapseOpen } = deps;

  let lastTick = performance.now();
  let modalPauseAt = 0;
  let timer = null;

  // v3.9.0：帧上下文（长生命周期对象，避免每帧分配）。
  const frameCtx = {
    S, dirty, log, toast,
    dt: 0, now: 0, frame: 0,
    // 初值与 v3.8.0 模块级 let 逐字一致，重构不引入首次帧行为差异
    lastOrchUnlocked: false,
    tideCachePhase: -1, tideCacheTimer: -1,
    corruptionCacheFloor: -1, wageStateCache: '',
    lastGateHash: '', relicSig: '',
    lastUnlockedCount: -1,
    lastAiUnlocked: false, lastAbVisible: false, lastAbEpOk: false,
  };

  function pause() { if (!modalPauseAt) modalPauseAt = Date.now(); }

  function resume() {
    if (!modalPauseAt) return;
    // 抉择弹框仍打开（如取消同归于尽二次确认）→ 保持暂停
    if (isCollapseOpen && isCollapseOpen()) return;
    const shift = Date.now() - modalPauseAt;
    modalPauseAt = 0;
    if (shift <= 0) return;
    shiftAbsoluteClocks(S, shift);
    S._lastActionAt = Date.now();
    lastTick = performance.now();
  }

  function tick(now) {
    frameCtx.frame++;
    const rawDt = (now - lastTick) / 1000;
    const dt = Math.max(0, Math.min(10, rawDt)); // v2.8.1：dt 上限 1→10s；v3.0.0：下限钳 0（时钟回拨/加速注入防负时间）
    // v3.3.5 反馈③：后台限流/挂起被钳掉的时间记账（单次上限 30 分钟），供裂隙计时补偿
    if (rawDt > 10) S._riftCatchup = Math.min(1800, (S._riftCatchup || 0) + Math.min(rawDt, 1800) - 10);
    lastTick = now;
    if (S.paused) {
      updatePausePreview(); // v2.5 ⑥：暂停弹框实时刷新（预计离线时间/收入）
      dirty.top = true; dirty.prestige = true;
      render();
      return;
    }
    // v2.9.0 优化②：模态暂停（确认/抉择弹框打开期间一切计时暂停；绝对时间戳恢复时顺延）
    if (modalPauseAt) { lastTick = now; return; }

    // v3.9.0：主循环只剩「四个资源流阶段 + 三个系统阶段」的调度骨架。
    frameCtx.dt = dt; frameCtx.now = now;
    const flowCtx = { S, dt, now, log, toast, tentacleTap: triggerTentacleTap };
    runFlows(flowCtx, FLOW_PHASES.EP_PRODUCE);
    runFlows(flowCtx, FLOW_PHASES.EP_AUX);
    runSystems(frameCtx, FRAME_PHASES.AFTER_EP_AUX);
    runFlows(flowCtx, FLOW_PHASES.PRODUCERS);
    runSystems(frameCtx, FRAME_PHASES.AFTER_PRODUCERS);
    runFlows(flowCtx, FLOW_PHASES.CONVERTERS);
    runSystems(frameCtx, FRAME_PHASES.FRAME);
  }

  function start(ms = 100) {
    if (timer) return;
    timer = setInterval(() => tick(performance.now()), ms);
  }
  function stop() { if (timer) { clearInterval(timer); timer = null; } }

  return {
    tick, start, stop, pause, resume, frameCtx,
    get lastTick() { return lastTick; },
    get paused() { return modalPauseAt > 0; },
  };
}
