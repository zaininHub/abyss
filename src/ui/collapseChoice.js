// v4.6.12：深渊吞噬·命运抉择从 main.js 抽出。
// 只负责弹框开合与两条结算分支；存档/置脏/时钟暂停都由调用方注入。
export function createCollapseChoice(deps) {
  const { S, save, dirty, log, toast, fmt, askConfirm,
    unlockAchievement, doPrestige, checkAch, pause, resume } = deps;

  function show() {
    const m = document.getElementById('collapse-modal');
    if (!m) return;
    pause(); // 抉择期间一切计时暂停（含崩溃倒计时/探索/buff/任务）
    m.style.display = 'flex';
  }

  function resolve(kind) {
    const m = document.getElementById('collapse-modal');
    if (m) m.style.display = 'none';
    S._collapseChoicePending = false;
    S._collapseAt = null; S._collapseTimer = 0;
    S.collapsed = false; // v3.0.1：显式清除崩溃标记（防刷新后启动检查再次弹出抉择）
    resume();
    if (kind === 'bribe') {
      // 贿赂深渊：上缴 90% EP，成为深渊的朋友——本局继续
      const paid = Math.floor((S.ep || 0) * 0.9);
      S.ep = Math.max(0, (S.ep || 0) - paid);
      S.corruption = 0;
      unlockAchievement(S, 'demon_friend');
      log(`贿赂深渊：上缴 ${fmt(paid)} EP（90%）——深渊收下了祭品，你成为了深渊的朋友（本局继续，腐化已被深渊收回）`, 'good');
      toast('🤝 成就解锁：恶魔的朋友');
      checkAch(); // 立即点亮成就面板
    } else {
      // 同归于尽：立即触发崩溃杀死深渊——本局湮灭并强制转生（湮灭残片 +1，成就「凝视深渊」）
      unlockAchievement(S, 'gaze_abyss');
      unlockAchievement(S, 'collapsed'); // 旧「被深渊吞噬」成就同步点亮
      S.abyssSplinter = (S.abyssSplinter || 0) + 1;
      S.collapsed = true;
      log('同归于尽：你引爆了全部效能核心——崩溃吞没了你，也杀死了深渊。新局将在灰烬中重启', 'bad');
      toast('🌑 成就解锁：凝视深渊');
      S.collapsed = false; // 崩溃已结算（强制转生是唯一收尾，非「转生逃离吞噬」）
      doPrestige(null);
      dirty.shop = true; dirty.tech = true; dirty.pets = true;
    }
    save(S);
    dirty.top = true; dirty.hero = true; dirty.corruption = true; dirty.prestige = true; dirty.projects = true;
  }

  function bind() {
    document.getElementById('collapse-bribe')?.addEventListener('click', () => resolve('bribe'));
    document.getElementById('collapse-mutual')?.addEventListener('click', () => {
      // 同归于尽不可撤销，加一道确认（确认期间同样计时暂停）
      askConfirm('同归于尽 · 最终确认', '崩溃将吞没本局（强制转生，湮灭残片 +1），深渊与你一同湮灭。\n确定执行？', () => resolve('mutual'));
    });
  }

  return { show, resolve, bind };
}
