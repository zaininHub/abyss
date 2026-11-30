// v4.6.8：存档/快照面板（导出、列表、覆盖/读取/删除/改名）从 main.js 抽出。
// 只做 DOM 与快照 API 的编排；S/存档读写/确认框/重置守卫全部由调用方注入。
import { SNAP_MAX, SNAP_NAME_MAX, listSnapshots, saveSnapshot, coverOldest, renameSnapshot, deleteSnapshot, overwriteSnapshot, snapshotData, fmtStamp } from '../modules/snapshots.js';

export function createSavePanel(deps) {
  const { S, save, toast, fmt, escHtml, askConfirm, SAVE_KEY, SAVE_VERSION, setResetGuard } = deps;
  // 快照 API 默认用真实模块，测试可整体替换（无需 localStorage）
  const snapApi = deps.snapshots || {
    list: listSnapshots, save: saveSnapshot, coverOldest, rename: renameSnapshot,
    remove: deleteSnapshot, overwrite: overwriteSnapshot, data: snapshotData,
  };
  const SNAP_MAX_ = deps.snapMax || SNAP_MAX;
  let saveListSig = '';

  function exportSave() {
  try {
    save(S);
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) { toast('导出失败：存档不存在'); return; }
    const blob = new Blob([raw], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `abyss_idle_v${SAVE_VERSION}_save_${Date.now()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast('存档已导出');
  } catch (e) {
    toast('导出失败：' + (e && e.message ? e.message : '未知错误'));
  }
}


  function onSnapSave() {
  const r = snapApi.save();
  if (r.ok) {
    renderSaveList(true);
    toast('快照已保存（' + snapApi.list().length + '/' + SNAP_MAX_ + '）');
    return;
  }
  if (r.needCover) {
    askConfirm('快照已满，覆盖最早的快照', `已保存 ${SNAP_MAX_} 个快照。新快照将覆盖最早的「${r.needCover.name}（${fmtStamp(r.needCover.time)}）」，确定保存？`, () => {
      const res = snapApi.cover(r.snap);
      if (res.ok) { renderSaveList(true); toast(res.covered ? '已覆盖旧快照，新快照已保存' : '快照已保存'); }
      else toast('保存失败：本地存储不可用');
    });
  } else {
    toast(r.reason || '保存失败');
  }
}


  function renderSaveList(force = false) {
  const box = document.getElementById('save-list');
  if (!box) return;
  const snaps = snapApi.list();
  const sig = snaps.map(s => `${s.id}|${s.time}|${s.name}|${(s.summary && s.summary.days) || 0}`).join(',') || 'empty'; // name 与归档天数均入签名
  // 同一份数据且列表已在位：跳过重建，保证按下与松开落在同一个按钮节点上（click 才会派发）
  if (!force && sig === saveListSig && box.childElementCount > 0) return;
  saveListSig = sig;
  const cnt = document.getElementById('save-count');
  if (cnt) cnt.textContent = `${snaps.length}/${SNAP_MAX_}`;
  // v4.2.0 反馈④：满槽后「新建」按钮直接灰显——不再走「覆盖最早」二次确认弹窗（用户要的交互）。
  //   玩家想开新档先手动删一条旧档，避免任何路径静默覆盖玩家快照。
  const newBtn = document.getElementById('save-new');
  if (newBtn) {
    newBtn.disabled = snaps.length >= SNAP_MAX_;
    newBtn.title = snaps.length >= SNAP_MAX_ ? `存档已满（${SNAP_MAX_}/${SNAP_MAX_}）——请先删除一条旧档再新建` : '新建一份全新初始存档（不影响当前进度，读取即可开始新档）';
  }
  box.innerHTML = '';
  if (!snaps.length) {
    box.innerHTML = `<div class="save-empty">暂无存档。点击「+ 新建」生成（最多 ${SNAP_MAX_} 个）。</div>`;
    return;
  }
  for (const sn of snaps) {
    const row = document.createElement('div');
    row.className = 'item snap-row';
    row.dataset.snap = sn.id;
    row.dataset.name = sn.name;
    row.dataset.time = sn.timeText;
    const sm = sn.summary || {};
    const lineName = sm.storyline === 'line_abyss' ? '深渊线' : sm.storyline === 'line_order' ? '秩序线' : sm.storyline === 'line_faith' ? '信仰线' : '默认线';
    row.innerHTML = `<div class="snap-main">
        <div class="name"><span>${sn.slot}. <span class="snap-name" title="点击重命名" tabindex="0" role="button">${escHtml(sn.name)}</span></span><span class="count mono">${sn.timeText}</span></div>
        <div class="snap-sub">${(Number(sm.days) || 0).toFixed(1)} 天 · 职级 ${sm.prestige || 0} · 第 ${sm.chapter || 1} 章 · ${lineName}</div>
      </div>
      <div class="snap-btns">
        <button class="btn snap-use" title="用此存档覆盖当前进度">读取</button>
        <button class="btn snap-overwrite" title="用当前进度覆盖此存档">覆盖</button>
        <button class="btn snap-export" title="导出此存档为 JSON">导出</button>
        <button class="btn snap-del" title="删除此存档">删除</button>
      </div>`;
    box.appendChild(row);
  }
}


  function onSaveListClick(e) {
  const li = e.target.closest('[data-snap]');
  if (!li) return;
  const id = li.dataset.snap;
  const label = `${li.dataset.name}（${li.dataset.time}）`;
  if (e.target.classList.contains('snap-use')) {
    askConfirm('使用快照覆盖当前进度', `将用「${label}」覆盖当前本地游戏，当前进度将丢失。\n确定继续？`, () => {
      const data = snapApi.data(id);
      if (!data) { toast('快照不存在'); return; }
      const cur = localStorage.getItem(SAVE_KEY);
      if (cur) localStorage.setItem(SAVE_KEY + '_bak', cur);
      // v4.3.8 BUGFIX：置位清档守卫——写入空档后到 reload 完成前，beforeunload / 5s 自动保存
      // 不得把内存中的旧 S 回写覆盖（与 doReset 同源；v438 实测未置位时空档读取被旧档覆盖）。
      setResetGuard(true);
      localStorage.setItem(SAVE_KEY, data);
      toast('已恢复快照，页面即将刷新');
      setTimeout(() => location.reload(), 600);
    });
  } else if (e.target.classList.contains('snap-overwrite')) {
    askConfirm('用当前进度覆盖该存档', `将用当前进度覆盖「${label}」。\n确定继续？`, () => {
      const cur = localStorage.getItem(SAVE_KEY);
      if (!cur) { toast('当前无存档'); return; }
      const r = snapApi.overwrite(id, cur);
      if (r.ok) { renderSaveList(true); toast('已用当前进度覆盖该存档'); }
      else toast(r.reason || '覆盖失败');
    });
  } else if (e.target.classList.contains('snap-export')) {
    const data = snapApi.data(id);
    if (!data) { toast('快照不存在'); return; }
    const blob = new Blob([data], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `abyss_save_${id}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast('存档已导出');
  } else if (e.target.classList.contains('snap-del')) {
    askConfirm('删除快照', `确定删除快照「${label}」？`, () => {
      snapApi.remove(id);
      renderSaveList(true);
      toast('快照已删除');
    });
  } else if (e.target.classList.contains('snap-name')) {
    beginSnapRename(e.target, id); // v4.2.3 反馈③：点名称改名
  }
}


  function beginSnapRename(spanEl, id) {
  if (!spanEl || spanEl._renaming) return;
  spanEl._renaming = true;
  const cur = spanEl.textContent;
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'snap-rename-input';
  input.maxLength = SNAP_NAME_MAX;
  input.value = cur;
  input.setAttribute('aria-label', '快照名称');
  spanEl.textContent = '';
  spanEl.appendChild(input);
  input.focus();
  input.select();
  let done = false;
  const finish = (saveIt) => {
    if (done) return;
    done = true;
    spanEl._renaming = false;
    if (!saveIt) { input.remove(); spanEl.textContent = cur; return; }
    const r = snapApi.rename(id, input.value);
    if (r.ok) {
      renderSaveList(true);
      toast(`快照已改名为「${r.name}」`);
    } else {
      input.remove();
      spanEl.textContent = cur;
      toast(r.reason || '改名失败');
    }
  };
  input.addEventListener('keydown', (e) => {
    e.stopPropagation(); // 不让输入内容触发全局快捷键
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
  });
  input.addEventListener('blur', () => finish(true));
  input.addEventListener('click', (e) => e.stopPropagation());
}

  return { exportSave, onSnapSave, renderSaveList, onSaveListClick, beginSnapRename, snapshotSig: () => saveListSig };
}
