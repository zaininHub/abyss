// v4.6.7：深渊交互（触手连击 / 凝视深渊）从 main.js 抽出——只读传入的 S/dirty 与注入的副作用函数。
// 拆出来的意义：这两段自带节流窗口与成就结算，是最容易在改版中被误动的部分，单独可测。
import { unlockAchievement } from '../core/achievementRegistry.js';

export function bindAbyssInteract({ S, dirty, save, log, toast, fmt, setGazeInteract }) {
  let tentacleTaps = [];
  // v4.6.26 反馈①：点击热区从「整条 32px 全宽条带」改为**触手本体**——
  //   旧热区与异兽悬浮窗（#pet-float 同在底部条带）重叠，点异兽会误触触手交互。
  //   命中判定：document 级委托（zone 与 .td-arm 是兄弟节点，arm 上的点击不冒泡到
  //   zone，必须监听更上层才能拿到触手本体的点击）。
  const tentacle = document.getElementById('tentacle-tap-zone');
  const onTentacleClick = (e) => {
    const deco = document.getElementById('tentacle-deco');
    if (!deco) return;
    // 只认触手臂本体：事件目标必须在 .td-arm 内（SVG 各部件可命中）
    if (!e.target || !e.target.closest || !e.target.closest('.td-arm')) return;
    deco.classList.remove('tap');
    void deco.offsetWidth; // 重排以重启动画
    deco.classList.add('tap');
    clearTimeout(S._tentacleTapTimer);
    S._tentacleTapTimer = setTimeout(() => deco.classList.remove('tap'), 600);
    // 触手有了真正的「交互」：连击触发深渊回应（日志只在结算时写一条，不展示逐次计数）
    const now = Date.now();
    tentacleTaps = tentacleTaps.filter(t => now - t < 5000);
    tentacleTaps.push(now);
    if (tentacleTaps.length >= 5 && !(S.achievements && S.achievements.tentacle_combo)) {
      tentacleTaps = [];
      const lost = (S.ep || 0) * 0.01;
      S.ep = Math.max(0, (S.ep || 0) - lost);
      unlockAchievement(S, 'tentacle_combo');
      log(`深渊回应了你的执念：触手连击收走了 ${fmt(lost)} EP`, 'bad');
      toast('🐙 深渊连击！-1% EP');
      dirty.achievements = true; dirty.top = true; dirty.hero = true;
    }
  };
  if (tentacle) {
    tentacle.addEventListener('click', onTentacleClick); // 兼容旧热区直点
  }
  // v4.6.26：触手本体命中（arm 不冒泡到 zone）——document 委托；夹具环境无 document.addEventListener 时跳过
  if (document.addEventListener) document.addEventListener('click', onTentacleClick);

  // v3.12.2：凝视深渊点击交互（视觉在 abyssGaze.js）。v3.12.7 ②：与触手同口径——5 秒 5 次，
  // 收走 20% EP 并点亮成就；已点亮后只回应「它记得你」，不再重复扣款。
  let gazeTaps = [];
  setGazeInteract(() => {
    const now = Date.now();
    gazeTaps = gazeTaps.filter(t => now - t < 5000);
    gazeTaps.push(now);
    const done = S.achievements && S.achievements.gaze_stare;
    if (gazeTaps.length < 5) {
      try { toast('👁 凝视深渊'); } catch (_) { /* 早期 toast 未就绪 */ }
      return;
    }
    gazeTaps = [];
    if (done) { // 已点亮过：只保留「它记得你」的回应，不再重复扣 EP
      log('深渊回望了你一眼——它记得你的凝视。', 'good');
      try { toast('👁 深渊记住了你'); } catch (_) { /* 同上 */ }
      return;
    }
    const lost = Math.max(0, (S.ep || 0) * 0.20);
    S.ep = Math.max(0, (S.ep || 0) - lost);
    unlockAchievement(S, 'gaze_stare');
    log(`深渊回望了你：一次凝视收走 ${fmt(lost)} EP`, 'bad');
    try { toast('👁 五目相对！-20% EP'); } catch (_) { /* 同上 */ }
    save(S);
    dirty.achievements = true; dirty.top = true; dirty.hero = true;
  });
}
