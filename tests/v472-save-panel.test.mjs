// v4.6.8 重构验收：存档/快照面板 —— 假快照 API + 假 DOM，验证渲染分支与四类操作。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSavePanel } from '../src/ui/savePanel.js';

function mk(snaps, over = {}) {
  const calls = [];
  const els = {};
  const makeEl = (id) => ({
    id, innerHTML: '', childElementCount: 0, disabled: false, title: '',
    appendChild(c) { calls.push(['append', c.dataset && c.dataset.snap]); },
    querySelectorAll() { return []; },
  });
  globalThis.document = {
    getElementById: id => (els[id] = els[id] || (id === 'save-list' ? { ...makeEl(id), appendChild: c => calls.push(['append', c.dataset && c.dataset.snap]) } : makeEl(id))),
    createElement: tag => ({ tag, className: '', dataset: {}, innerHTML: '', appendChild() {} }),
  };
  const panel = createSavePanel({
    S: {}, save: () => {}, toast: m => calls.push(['toast', m]), fmt: n => String(n),
    escHtml: s => s, askConfirm: (t, m, fn) => fn(), SAVE_KEY: 'k', SAVE_VERSION: 1,
    setResetGuard: v => calls.push(['resetGuard', v]), snapMax: 3,
    snapshots: {
      list: () => snaps, save: () => ({ ok: true }),
      cover: () => ({ ok: true, covered: true }), rename: () => ({ ok: true, name: 'n' }),
      remove: id => calls.push(['remove', id]), overwrite: () => ({ ok: true }),
      data: () => '{}',
    },
    ...over,
  });
  return { panel, calls, els };
}

test('v4.6.8 空列表：渲染空态提示', () => {
  const { panel, els } = mk([]);
  panel.renderSaveList(true);
  assert.match(els['save-list'].innerHTML, /暂无存档/);
});

test('v4.6.8 有快照：计数/新建按钮灰显按上限判定', () => {
  const snaps = [
    { id: 'a', slot: 1, time: 1, timeText: '1m', name: 'A', summary: { days: 3, prestige: 1, chapter: 2, storyline: 'line_order' } },
    { id: 'b', slot: 2, time: 2, timeText: '2m', name: 'B', summary: {} },
    { id: 'c', slot: 3, time: 3, timeText: '3m', name: 'C', summary: {} },
  ];
  const { panel, els, calls } = mk(snaps);
  panel.renderSaveList(true);
  assert.equal(els['save-count'].textContent, '3/3');
  assert.equal(els['save-new'].disabled, true);
  assert.deepEqual(calls.filter(c => c[0] === 'append').map(c => c[1]), ['a', 'b', 'c']);
});

test('v4.6.8 保存快照：成功提示 / 满槽走覆盖确认', () => {
  const { panel, calls } = mk([]);
  panel.onSnapSave();
  assert.ok(calls.some(c => c[0] === 'toast' && /快照已保存/.test(c[1])));
  const full = mk([], { snapshots: { list: () => [], save: () => ({ ok: false, needCover: { name: 'X', time: 1 } }), cover: () => ({ ok: true, covered: true }) } });
  full.panel.onSnapSave();
  assert.ok(full.calls.some(c => c[0] === 'toast' && /已覆盖旧快照/.test(c[1])));
});

test('v4.6.8 列表点击：读取前置清档守卫；删除走确认', () => {
  const { panel, calls } = mk([]);
  const li = { dataset: { snap: 'a', name: 'A', time: '1m' } };
  const target = { classList: { contains: c => c === 'snap-use' }, closest: () => li };
  // 读取分支只走到 localStorage 写入前的 toast/setResetGuard，location.reload 在 setTimeout 内不会同帧执行
  globalThis.localStorage = { getItem: () => null, setItem: () => {} };
  globalThis.location = { reload: () => {} };
  panel.onSaveListClick({ target });
  assert.ok(calls.some(c => c[0] === 'resetGuard' && c[1] === true), '读档前必须置位清档守卫');
  const target2 = { classList: { contains: c => c === 'snap-del' }, closest: () => li };
  panel.onSaveListClick({ target: target2 });
  assert.ok(calls.some(c => c[0] === 'remove' && c[1] === 'a'));
});

test('v4.6.8 结构守卫：快照面板只在 ui/savePanel.js 实现', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.ok(main.includes("from './ui/savePanel.js'"));
  assert.ok(!/function renderSaveList\(/.test(main), 'main.js 不得再实现存档列表渲染');
  assert.ok(!/function onSnapSave\(/.test(main));
  assert.match(main, /const savePanel = createSavePanel\(\{/);
});
