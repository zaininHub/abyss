// v2.0 剧情模块：使用 Provider 获取故事线相关章节
// v3.6.0 方向⑥：章节推进统一走 data/chapters.js 的 minDays 门控（3-7 天/章、不回退），
// 此前本模块自带一份「取最后一个满足条件的章节」实现，导致主循环一天连跳十几个章节。
import { S } from '../state.js';
import { getChapters } from '../core/provider.js';
import { currentChapter as gatedChapter } from '../data/chapters.js';
import { chapterTasksReady } from './tasks.js'; // v4.5.0：章节推进 = 职守全清 + 本章内晋升一次

function currentChapter(S) {
  const chapters = getChapters();
  if (!chapters || chapters.length === 0) {
    return { id: 1, name: '第一章 · 入职', desc: '你是矩阵科技内网中一个效能优化脚本。' };
  }
  let next;
  try { next = gatedChapter(S, chapters); } catch { return chapters[0]; }
  // v4.5.0：主线章节推进 = 本章职守全清 + 本章内至少晋升一次（用户口径：禁止天数门）。
  //   职守本身已经覆盖了本章的内容量（科技/建筑/远征/信仰…），因此主线不再看旧 cond：
  //   cond 里的 techCount 之类会被晋升重置，若同时作为放行条件会与「晋升一次」互相锁死。
  //   番外（19+）仍按各自 cond 推进，不受职守限制。
  const curId = parseInt(String(S.chapter || '1'), 10) || 1;
  if (curId <= 18) {
    const cur = chapters.find(c => c.id === curId) || next;
    if (!chapterTasksReady(S)) return cur; // 职守未清 / 本章还没晋升 → 停在本章
    // 数据层已满足下一章 cond（含变体分支 6A/7A）→ 直接用它，一次只推进一章
    const nextRank = next ? (parseInt(String(next.id), 10) || 0) : 0;
    if (nextRank > curId) return next;
    // 主线：cond 常被晋升重置（如 techCount），职守已覆盖同等内容量 → 按序推进一章
    if (curId >= 18) return next;
    const cand = chapters.find(c => (parseInt(String(c.id), 10) || 0) === curId + 1);
    return cand || next || cur;
  }
  return next;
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
