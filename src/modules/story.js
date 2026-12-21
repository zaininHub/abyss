// v2.0 剧情模块：使用 Provider 获取故事线相关章节
// 章节推进不再由主循环自动完成：currentChapter 只返回已落盘的 S.chapter；
// 玩家满足条件后点击晋升时，由 prestige.doPrestige 调用 nextChapterOnPrestige / enterChapter 落章。
import { S } from '../state.js';
import { getChapters } from '../core/provider.js';
import { currentChapter as gatedChapter } from '../data/chapters.js';
import { chapterTasksReady } from './tasks.js';
import { chapterCode, chapterRank } from '../core/storylineContent.js';
import { unlocksAtChapter } from '../data/chapterUnlocks.js';
import { addRp } from './economy.js';

function isForward(from, to) {
  if (!to) return false;
  const [fromNum, fromSuffix] = chapterRank(from);
  const [toNum, toSuffix] = chapterRank(to);
  return toNum > fromNum || (toNum === fromNum && toSuffix > fromSuffix);
}

// 当前显示章节只认已经落盘的 S.chapter——章节推进必须由玩家在满足条件后点击晋升触发，
// 不再在渲染/主循环里自动推进。
function currentChapter(st = S) {
  const chapters = getChapters();
  if (!chapters || chapters.length === 0) {
    return { id: 1, name: '第一章 · 入职', desc: '你是矩阵科技内网中一个效能优化脚本。' };
  }
  const stored = String((st && st.chapter) || '1');
  return chapters.find(c => String(c.id) === stored) || chapters[0];
}

// 计算一次晋升后应进入的下一章；由 doPrestige 在真正重置前调用。
// 主线 1~18：本章职守已清后，按序进入下一章（一次一章，不使用会被晋升重置的 cond）；
// 番外（19+）与变体分支：沿用各自 cond，但同样只在晋升时落章。
export function nextChapterOnPrestige(st = S) {
  const chapters = getChapters();
  if (!chapters || chapters.length === 0) return null;
  let next;
  try { next = gatedChapter(st, chapters); } catch { return null; }
  const curId = parseInt(String(st.chapter || '1'), 10) || 1;
  let target = null;
  if (curId <= 18) {
    if (!chapterTasksReady(st)) return null; // 职守未清 / 引导链未完成 → 晋升不推章
    // 数据层已满足下一章 cond（含变体分支 6A/7A）→ 直接用它，一次只推进一章
    const nextRank = next ? (parseInt(String(next.id), 10) || 0) : 0;
    if (nextRank > curId) target = next;
    // 主线：cond 常被晋升重置（如 techCount），职守已覆盖同等内容量 → 按序推进一章
    else if (curId >= 18) target = next;
    else target = chapters.find(c => (parseInt(String(c.id), 10) || 0) === curId + 1) || next;
  } else {
    target = next;
  }
  return target && isForward(st.chapter, target.id) ? target : null;
}

// 落章的统一状态变更：章节、图鉴、章节馈赠 RP。返回信息供晋升/日志侧使用。
export function enterChapter(st, ch) {
  if (!st || !ch) return null;
  const id = String(ch.id);
  const chId = parseInt(id, 10) || 1;
  st.chapter = id;
  st.chapterEnteredAt = Date.now();
  st.chaptersUnlocked = st.chaptersUnlocked || {};
  st.chaptersUnlocked['default'] = st.chaptersUnlocked['default'] || [];
  const code = chapterCode(id);
  if (!st.chaptersUnlocked['default'].includes(code)) st.chaptersUnlocked['default'].push(code);
  const gift = Math.max(5, chId * 5);
  addRp(gift);
  return { chapter: ch, chId, gift, code, unlocked: unlocksAtChapter(chId).length > 0 };
}

export function renderStoryBar(container, st = S) {
  if (!container) return;
  const ch = currentChapter(st);
  // v4.2.0 反馈⑦：剧情文案不再省略号截断——旧版 max-width:280px + nowrap + ellipsis
  //   让「你的岗位是这张工…」看不到后半句。改为完整换行显示，章节名/正文各归其位。
  // v4.3.3 反馈④：「剧情」角标与章节名强制同行（inline-flex 组不被 flex-wrap 拆开），角标字号加大。
  // v4.3.5 反馈①：宽屏三段同行（正文过长单行 ellipsis），title 保留完整文本兜底；窄屏 CSS 恢复换行。
  container.innerHTML = `<span class="ch-head"><span class="ch-label">剧情</span>
    <span id="ch-name" style="color:var(--purple);font-weight:600">${ch.name}</span></span>
    <span id="ch-desc" title="${String(ch.desc).replace(/"/g, '&quot;')}">${ch.desc}</span>`;
}

export { currentChapter };
