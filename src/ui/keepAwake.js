// v4.6.5：浏览器保活（Wake Lock）从 main.js 抽出——状态（sentinel）与存档读写由外部注入，
// 便于在无浏览器环境下单测「开关意图 ↔ 锁请求」的收敛逻辑。
export function createKeepAwake({ S, save, toast, log, supported }) {
  let sentinel = null;
  async function request() {
    if (!supported || sentinel) return !!sentinel;
    try {
      sentinel = await navigator.wakeLock.request('screen');
      // 浏览器可能在系统休眠/切标签时主动释放——监听 release 后按开关意图重请求
      sentinel.addEventListener('release', () => { sentinel = null; if (S.keepAwake) request(); }, { once: true });
      return true;
    } catch { sentinel = null; return false; }
  }
  async function release() {
    if (!sentinel) return;
    const s = sentinel; sentinel = null;
    try { await s.release(); } catch { /* 已释放/页面隐藏：忽略 */ }
  }
  function syncUI() {
    const btn = document.getElementById('keep-awake-btn');
    if (!btn) return;
    const on = !!S.keepAwake;
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.classList.toggle('on', on);
    btn.classList.toggle('unsupported', !supported);
    btn.title = !supported
      ? '当前浏览器不支持屏幕保活（Wake Lock），开关不可用'
      : on ? '已开启保活：屏幕保持唤醒，防止休眠中断挂机产出（点击关闭）'
        : '保持屏幕唤醒：防止休眠/息屏导致浏览器挂起、挂机产出中断（点击开启）';
  }
  function bind() {
    const btn = document.getElementById('keep-awake-btn');
    if (!btn) return;
    syncUI();
    btn.addEventListener('click', async () => {
      if (!supported) { toast('此浏览器不支持屏幕保活（Wake Lock）'); return; }
      S.keepAwake = !S.keepAwake;
      save(S);
      if (S.keepAwake) {
        const ok = await request();
        if (!ok) { S.keepAwake = false; save(S); toast('保活请求被浏览器拒绝，未开启'); }
        else log('浏览器保活已开启：屏幕保持唤醒，挂机产出不再因休眠中断', 'good');
      } else {
        await release();
        log('浏览器保活已关闭', 'bad');
      }
      syncUI();
    });
    // 切回前台时浏览器可能已释放锁——仅在开关仍打开时重请求（开关意图为单一真源）
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && S.keepAwake && !sentinel) request();
    });
    // 启动即按存档偏好请求（多数浏览器要求用户手势，首次可能被拒——下次点击/切前台会重试）
    if (S.keepAwake) request();
  }
  return { request, release, syncUI, bind, get sentinel() { return sentinel; } };
}
